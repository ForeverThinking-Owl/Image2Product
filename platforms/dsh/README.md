# Image2Project for DeepSeek Harness

The original DSH entry point for the shared Image2Project engine, version 0.73.0-rc.1. For Pi, Codex, WorkBuddy and Qwen Code, use the repository-level portable package and the cross-platform guide.

This directory contains the DSH adapter source, not a standalone installation package. Build the self-contained package from the repository root, then install it:

~~~sh
npm run build
dsh plugin --profile desktop add ./dist/dsh-image2project
~~~

Requires DSH >=0.2.0 <0.4.0 and Node 24+. Use runsRoot to customize local storage.

The shared local runtime provides 36 methods and uses a packaged geometry kernel. Check the reported scope before promising a drawing. Preserve private projects and account settings. See the shared workflow for workspace review and the current single-file handoff limits.
