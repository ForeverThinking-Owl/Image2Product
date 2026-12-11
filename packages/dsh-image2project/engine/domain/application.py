"""Host-only application bootstrap from the existing bundled Python source."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from i2p_interfaces.revision_stdio import main

if __name__ == "__main__":
    main()
