# Python dependency locks

cad-linux-py312.txt pins the direct and transitive dependencies for Linux/Python 3.12 CAD. Install in a clean virtual environment with python -m pip install -r requirements/cad-linux-py312.txt and python -m pip check. The separate runtime lock pins Pillow. These are platform-specific version locks, not hashed wheels or guaranteed locks for other operating systems. Review and validate dependency changes before regenerating locks; do not update packages during a project. Blender and optional external software require their own reviewed installations.
