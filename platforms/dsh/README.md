# Image2Project for DeepSeek Harness

The original DSH entry point for the shared Image2Project engine, version 0.64.0-alpha.3. For Pi, Claude Code, Codex, WorkBuddy, QwenWork and Doubao, use the repository-level portable package and the cross-platform guide.

This directory contains the DSH adapter source, not a standalone installation package. Build the self-contained package from the repository root, then install it:

~~~sh
npm run build:packages
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~

Requires DSH >=0.2.0 <0.4.0, Node 20+ and Python 3.10+. Use runsRoot and pythonPath only to customize local storage and viewing.

Engineering requires the remote service at https://foreverthinking.cn. The two project tools send a concise brief, design parameters, selected product IDs, relevant observations, review actions and any supplied inspection facts over HTTPS. Keep source images, conversations, secrets, identifying information and unrelated files out of tool arguments. Use the host to interpret images. Never send paths or entire workspaces. If transmission is declined or the service is unavailable, stop engineering. You can still browse existing work. No local CAD fallback or implicit upload of an old project.
