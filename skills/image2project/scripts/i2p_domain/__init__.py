"""Desktop panel model with a transitional, locked set of supporting modules.

The isolated project entry supplies just the client and its verified kernel.
The two directories have disjoint module names. Keep the knowledge reader's
historical format identifier independent of the plugin release version.
"""
from pkgutil import extend_path

__path__ = extend_path(__path__, __name__)
__version__ = "0.57.0a1"
