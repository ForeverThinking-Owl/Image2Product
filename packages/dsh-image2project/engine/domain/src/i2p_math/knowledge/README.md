# Mathematical knowledge registry

Edit the category-specific entries.json files, and keep metadata.json entry_order and category_files synchronized. Run `python3 scripts/sync-math-knowledge.py --write` to regenerate catalog.json. The generated catalog is the runtime discovery index. Each entry has a stable ID, kind, version, assumptions and links to registered algorithms. Empirical entries remain empty until a sourced and validated relationship is available. Do not confuse heuristic thresholds, material properties and universal constants. See docs/MATH-KNOWLEDGE-AND-PRECISION.md.
