# Image2Project for DeepSeek Harness

The original DSH entry point for the shared Image2Project engine, version 0.64.0-alpha.3. For Pi, Claude Code, Codex, WorkBuddy, QwenWork and Doubao, use the repository-level portable package and the cross-platform guide.

This directory contains the DSH adapter source, not a standalone installation package. Build the self-contained package from the repository root, then install it:

~~~sh
npm run build:packages
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~

Requires DSH >=0.2.0 <0.4.0, Node 20+ and Python 3.10+. Use runsRoot and pythonPath only to customize local storage and viewing.

The desktop saves projects locally. New calculations use the separate Core service at http://127.0.0.1:8765 or I2P_CORE_URL. On CHECK_CORE, check this service before retrying. STEP requires its CAD option. PDF and DXF require local drawing libraries. Keep source images, paths, conversations, secrets and unrelated files out of tool inputs. The host interprets images and has its own network policy.
