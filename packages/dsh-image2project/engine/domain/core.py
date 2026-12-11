"""Source-bundle entry point. Only this boundary selects the packaged import root."""
import sys
from pathlib import Path

# Node starts Python with -I; explicitly load only this bundled source directory.
sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from i2p_domain.protocol import main

if __name__ == "__main__":
    main()
