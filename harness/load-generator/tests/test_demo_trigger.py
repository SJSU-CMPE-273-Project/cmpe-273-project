from demo_trigger import DEMO_TARGET, smoke_command


def test_demo_target_is_allowlisted():
    assert DEMO_TARGET in {"adapter", "iggy"}


def test_smoke_command_is_fixed_and_bounded():
    command = smoke_command("safe-test")

    assert command[command.index("--target") + 1] == DEMO_TARGET
    assert command[command.index("--phase") + 1] == "3s@1"
    assert command[command.index("--accounts") + 1] == "1"
    assert command[command.index("--run-tag") + 1] == "safe-test"
    assert "--adapter-url" not in command
    assert "--iggy" not in command
