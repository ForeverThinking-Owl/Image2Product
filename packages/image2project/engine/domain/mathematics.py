"""Source bundle entry point for the fixed math transport."""
import signal
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from i2p_interfaces.math_stdio import main


def interrupted(signum, frame):
    # On POSIX this raises through subprocess.run so it can terminate its child.
    raise KeyboardInterrupt()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupted)
    main()
