# Image2Project for DeepSeek Harness

The original DSH entry point for the shared Image2Project engine, version 0.71.0-alpha.1. For Pi, Claude Code, Codex, WorkBuddy, QwenWork and Doubao, use the repository-level portable package and the cross-platform guide.

This directory contains the DSH adapter source, not a standalone installation package. Build the self-contained package from the repository root, then install it:

~~~sh
npm run build
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~

Requires DSH >=0.2.0 <0.4.0, Node 20+ and Python 3.10+. Use runsRoot and pythonPath only to customize local storage and viewing.

The desktop saves projects locally. Its 17 engineering methods run offline. On CHECK_CALCULATION, inspect the inputs and installed package before retrying. STEP and measured solid checks run in the local CAD interpreter. On CHECK_CAD, inspect the error and check I2P_CAD_PYTHON. Never start a service or claim an unchecked result. PDF and DXF require local drawing libraries. Keep source images, paths, conversations, secrets and unrelated files out of tool inputs. The host interprets images and has its own network policy.
