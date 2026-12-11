"""Host-only entry point for the unified connector registry."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from i2p_connectors.protocol import main
if __name__=="__main__":main()
