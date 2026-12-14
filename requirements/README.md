# Python dependency locks

New panel project exports use ezdxf for DXF readback and ReportLab for A3 plots in the CAD interpreter. A G30 smoke run exercised CadQuery 2.7.0, ezdxf 1.4.5 and ReportLab 4.4.9. The existing Linux lock retains its CadQuery 2.8.0 baseline and adds ReportLab and charset-normalizer. Validate the full lock separately on a clean target.

cad-linux-py312.txt pins the direct and transitive dependencies for Linux/Python 3.12 CAD. Install in a clean virtual environment with python -m pip install -r requirements/cad-linux-py312.txt and python -m pip check. The separate runtime lock pins Pillow. These are platform-specific version locks, not hashed wheels or guaranteed locks for other operating systems. Review and validate dependency changes before regenerating locks; do not update packages during a project. Blender and optional external software require their own reviewed installations.
