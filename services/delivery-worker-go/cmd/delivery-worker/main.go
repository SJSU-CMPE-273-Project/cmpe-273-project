package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/SJSU-CMPE-273-Project/cmpe-273-project/contracts"
	pb "github.com/SJSU-CMPE-273-Project/cmpe-273-project/gen/go/relayguard/v1"
	"github.com/SJSU-CMPE-273-Project/cmpe-273-project/internal/telemetry"
	delivery "github.com/SJSU-CMPE-273-Project/cmpe-273-project/services/delivery-worker-go"
	"github.com/twmb/franz-go/pkg/kgo"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
	"go.temporal.io/sdk/activity"
	"go.temporal.io/sdk/client"
	"go.temporal.io/sdk/worker"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil && ctx.Err() == nil {
		slog.Error("delivery worker stopped", "reason", "dependency_or_handoff_failure", "err", err)
		os.Exit(1)
	}
}

func run(ctx context.Context) error {
	temporalClient, err := client.DialContext(ctx, client.Options{HostPort: env("TEMPORAL_ADDRESS", "localhost:7233"), Namespace: env("TEMPORAL_NAMESPACE", "relayguard")})
	if err != nil {
		return err
	}
	defer temporalClient.Close()
	if len(os.Args) > 1 && os.Args[1] == "replay" {
		if len(os.Args) != 4 || strings.TrimSpace(os.Args[3]) == "" {
			return errors.New("usage: delivery-worker replay EVENT_ID OPERATOR")
		}
		return delivery.StartReplay(ctx, temporalClient, os.Args[2], os.Args[3])
	}

	// Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set. A tracing problem must
	// never stop delivery, so a failed setup is logged and the worker runs on.
	if shutdown, err := telemetry.Setup(ctx, "delivery-worker"); err != nil {
		slog.Warn("tracing disabled", "reason", "setup_failed")
	} else {
		defer func() {
			flush, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_ = shutdown(flush)
		}()
	}

	brokers := kgo.SeedBrokers(strings.Split(env("KAFKA_BROKERS", "localhost:9094"), ",")...)
	kafka, err := kgo.NewClient(brokers, kgo.RequiredAcks(kgo.AllISRAcks()), kgo.RecordDeliveryTimeout(10*time.Second))
	if err != nil {
		return err
	}
	defer kafka.Close()
	publishDLQ := func(ctx context.Context, dl *pb.DeadLetter) error {
		data, err := proto.Marshal(dl)
		if err != nil {
			return errors.New("encode_dlq")
		}
		return kafka.ProduceSync(ctx, &kgo.Record{Topic: "notifications.dlq", Key: []byte(dl.GetOriginal().GetAccountId()), Value: data}).FirstErr()
	}
	w := worker.New(temporalClient, delivery.TaskQueue, worker.Options{})
	w.RegisterWorkflow(delivery.AccountWorkflow)
	w.RegisterWorkflow(delivery.ReplayWorkflow)
	adapters := &delivery.Adapters{}
	ledger := &delivery.Ledger{DSN: env("DATABASE_URL", "postgresql://relayguard:relayguard@localhost:5432/relayguard"), Adapters: adapters, Publish: publishDLQ}
	w.RegisterActivityWithOptions(ledger.Send, activity.RegisterOptions{Name: delivery.AttemptActivity})
	w.RegisterActivityWithOptions(ledger.DeadLetter, activity.RegisterOptions{Name: delivery.DeadLetterActivity})
	w.RegisterActivityWithOptions(ledger.Expire, activity.RegisterOptions{Name: delivery.ExpireActivity})
	w.RegisterActivityWithOptions(ledger.LoadReplay, activity.RegisterOptions{Name: delivery.LoadReplayActivity})
	if err := w.Start(); err != nil {
		return err
	}
	defer w.Stop()
	dispatchCtx, stopDispatch := context.WithCancel(ctx)
	dispatchDone := make(chan struct{})
	dispatcher := &delivery.ReplayDispatcher{DSN: ledger.DSN, Temporal: temporalClient}
	go func() { defer close(dispatchDone); dispatcher.Run(dispatchCtx) }()
	defer func() { stopDispatch(); <-dispatchDone }()
	slog.Info("delivery worker ready")
	// One worker.handoff span per handoff try, so a retried record shows
	// each try in the trace.
	handoff := func(ctx context.Context, record *kgo.Record) (err error) {
		ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		event, decodeErr := decode(record)
		span := startHandoffSpan(&ctx, record, event)
		defer func() {
			if err != nil {
				span.SetStatus(codes.Error, "handoff_failed")
			}
			span.End()
		}()
		if decodeErr != nil {
			span.SetAttributes(attribute.String("relayguard.outcome", "invalid_kafka_record"))
			if err := publishDLQ(ctx, &pb.DeadLetter{Original: event, Reason: "invalid_kafka_record", DeadLetteredAt: timestamppb.Now()}); err != nil {
				return fmt.Errorf("publish DLQ: %w", err)
			}
			return nil
		}
		if err := delivery.Submit(ctx, temporalClient, event); err != nil {
			return fmt.Errorf("signal account workflow: %w", err)
		}
		return nil
	}
	for ctx.Err() == nil {
		consumer, err := kgo.NewClient(brokers, kgo.ConsumerGroup("delivery-worker"), kgo.ConsumeTopics("notifications.requested"), kgo.DisableAutoCommit(), kgo.BlockRebalanceOnPoll())
		if err != nil {
			return err
		}
		err = consume(ctx, consumer, handoff)
		consumer.Close()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		// Rejoin from committed offsets. Polling the same client here could
		// skip the failed batch and later commit past it.
		slog.Warn("restarting Kafka consumer", "err", err)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
	}
	return ctx.Err()
}

// startHandoffSpan starts the span for handing one Kafka record to Temporal,
// continuing the producer's trace from the event's traceparent, and puts it
// in *ctx. A record that did not decode still gets a span, with no parent.
func startHandoffSpan(ctx *context.Context, record *kgo.Record, event *pb.NotificationRequested) trace.Span {
	opts := []trace.SpanStartOption{
		trace.WithSpanKind(trace.SpanKindConsumer),
		trace.WithAttributes(
			attribute.String("messaging.system", "kafka"),
			attribute.String("messaging.destination.name", record.Topic),
			attribute.Int64("messaging.kafka.partition", int64(record.Partition)),
			attribute.Int64("messaging.kafka.offset", record.Offset),
		),
	}
	parent := *ctx
	if event != nil {
		parent = telemetry.FromTraceparent(parent, event.Traceparent)
		opts = append(opts, trace.WithAttributes(telemetry.EventAttributes(event.EventId, event.AccountId, event.Sequence)...))
	}
	var span trace.Span
	*ctx, span = telemetry.Tracer().Start(parent, "worker.handoff", opts...)
	return span
}

func consume(ctx context.Context, kafka *kgo.Client, handoff func(context.Context, *kgo.Record) error) error {
	for ctx.Err() == nil {
		fetches := kafka.PollRecords(ctx, 64)
		err := fetches.Err()
		if err != nil {
			err = fmt.Errorf("poll Kafka: %w", err)
		} else {
			err = handoffBatch(ctx, fetches.Records(), handoff, kafka.CommitRecords)
		}
		kafka.AllowRebalance()
		if err != nil {
			return err
		}
	}
	return ctx.Err()
}

func handoffBatch(ctx context.Context, records []*kgo.Record, handoff func(context.Context, *kgo.Record) error, commit func(context.Context, ...*kgo.Record) error) error {
	if len(records) == 0 {
		return nil
	}
	// The Kafka key is the account ID. Preserve its signal order because the
	// workflow can advance its high-water mark as soon as a signal arrives.
	byAccount := make(map[string][]*kgo.Record)
	for _, record := range records {
		key := string(record.Key)
		byAccount[key] = append(byAccount[key], record)
	}
	batchCtx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var wg sync.WaitGroup
	for _, accountRecords := range byAccount {
		wg.Go(func() {
			for _, record := range accountRecords {
				if batchCtx.Err() != nil {
					return
				}
				if err := retryHandoff(batchCtx, record, handoff); err != nil {
					cancel(err)
					return
				}
			}
		})
	}
	wg.Wait()
	if err := context.Cause(batchCtx); err != nil {
		return err
	}
	if err := commit(ctx, records...); err != nil {
		return fmt.Errorf("commit Kafka batch: %w", err)
	}
	return nil
}

// Retry the current record before advancing this account. Bound retries
// while rebalances are blocked, then let the consumer rejoin on failure.
func retryHandoff(ctx context.Context, record *kgo.Record, handoff func(context.Context, *kgo.Record) error) error {
	for attempt := 1; ; attempt++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err := handoff(ctx, record)
		if err == nil {
			return nil
		}
		if attempt == 3 {
			return fmt.Errorf("handoff partition %d offset %d after %d attempts: %w", record.Partition, record.Offset, attempt, err)
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		slog.Warn("retrying Kafka handoff", "partition", record.Partition, "offset", record.Offset, "attempt", attempt, "err", err)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Duration(attempt) * 250 * time.Millisecond):
		}
	}
}

func decode(record *kgo.Record) (*pb.NotificationRequested, error) {
	e := new(pb.NotificationRequested)
	if proto.Unmarshal(record.Value, e) != nil {
		return nil, errors.New("invalid_protobuf")
	}
	if string(record.Key) != e.AccountId {
		return e, errors.New("account_key_mismatch")
	}
	data, err := protojson.Marshal(e)
	if err != nil {
		return e, err
	}
	checked, err := contracts.Decode(data)
	if err != nil {
		return e, err
	}
	return checked, nil
}
