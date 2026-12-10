# Image2Project for DeepSeek Harness

Turn **one photo of a real, man-made object** into a reviewable reconstruction prompt,
a text-only Prompt Card, and a 3D model from Tripo — without leaving the chat.

The session model looks at the photo itself. This plugin adds no vision API of its own,
so there is no second key and no second bill.

> 中文速览：装好这个插件，把实物照片的绝对路径发给 DSH，说「用 image2project 做模型」即可。
> 模型会自己看图、写结构化识别、问你选主体和侧重点、出约束提示词和审核卡片，
> 最后在你批准后提交 Tripo 并下载模型。所有产物落在工作区的 `i2p-runs/` 下。

## Install

```sh
dsh plugin --profile <profile> add dsh-image2project
```

Then open a session in the workspace where you want runs to live and say:

> Use image2project on /absolute/path/photo.jpg

The plugin contributes a skill (`image2project`) plus ten `i2p_*` tools, so the model
knows the order of operations. You can also drive it explicitly.

## First run

1. `i2p_doctor` — reports what this machine can do and what is missing.
2. Give the plugin a Tripo API key (see **Configuration**).
3. Talk to it. Nothing else is required: runs, recognition and prompts are local.

## What it does, step by step

| Step | Tool | What it guarantees |
|---|---|---|
| Environment check | `i2p_doctor` | Says what is missing instead of failing later |
| Archive the photo | `i2p_create_project` | Copies read-only, records real format, pixels, sha256 |
| Recognition | `i2p_save_recognition` | Validates every field and returns exact field paths on error |
| Admission | (inside the above) | Refuses people, real animals, plants and pure scenery |
| Human decision | `i2p_confirm` | Requires the user's own words; no default mode |
| Constraint prompt | `i2p_build_prompt` | Deterministic: same input ⇒ same text and sha256 |
| Prompt Card | `i2p_prompt_card` | Text card, no AI image, same PNG bytes every time |
| Balance | `i2p_tripo_balance` | Read-only; finds which Tripo site the key belongs to |
| Generate | `i2p_tripo_submit` | Refuses without approval, refuses while a task is active |
| Wait + download | `i2p_tripo_status` | Verifies GLB v2, records sha256 and the credit delta |
| Parts plan | `i2p_save_parts` | What the object is made of, as validated data |
| Parts model | `i2p_build_parts` | One named node per part, so the viewer can take it apart |
| Fallback model | `i2p_fallback_model` | No Tripo? Extrude the photo's silhouette into a closed relief, labelled as such |
| Six views | `i2p_render_views` | Blender renders 6 orthographic views + a labelled contact sheet |
| Lock | `i2p_lock_model` | Requires valid model bytes, 6 intact views, and the user's own words |
| Web deliverable | `i2p_web_deliverable` | One self-contained HTML: 7 camera angles, auto-rotate, zoom, axis gizmo, material list, openable from disk |
| STL | `i2p_print_deliverable` | Exports at a size you declare; reports watertightness honestly |
| Drawing sheet | `i2p_engineering_deliverable` | A3 PNG + PDF, dimensions derived from your declared size |

## Configuration

Config lives in your DSH profile's `cordis.patch.yml`. Only the keys you set are
overridden; everything else uses the default:

```yaml
- id: image2project
  config:
    tripoDomain: com          # China site instead of the international one
    runsRoot: /data/i2p-runs  # default is <workspace>/i2p-runs
```

| Key | Default | Meaning |
|---|---|---|
| `runsRoot` | `<workspace>/i2p-runs` | Where run directories are created |
| `pythonPath` | auto-detected | Python 3 used to render the Prompt Card |
| `blenderPath` | auto-detected | Blender 4.x/5.x used to render the six views |
| `tripoApiKeyEnv` | `TRIPO_API_KEY` | Environment variable that holds the key |
| `tripoApiKey` | empty | Key inline (less safe than the other two) |
| `tripoBaseUrl` | empty | Override the API base (proxy/testing); pins the site |
| `tripoDomain` | `ai` | `ai` = openapi.tripo3d.ai, `com` = openapi.tripo3d.com |
| `tripoModel` | `v3.1-20260211` | Passed to Tripo unchanged |

Environment: `I2P_PYTHON` (interpreter), `I2P_FONT` (card font).

### Where the Tripo key goes

First non-empty wins:

1. `config.tripoApiKey`
2. the environment variable named by `tripoApiKeyEnv`
3. `~/.dsh/i2p/tripo_api_key.txt` — recommended: not in git, not in config, survives workspace changes

The file holds a single line, the key itself.

## Safety rules that are enforced, not documented

- **Spending needs consent.** `i2p_tripo_submit` returns an error before any network
  call unless `approval.confirmed` is true and `approval.user_answer` carries the
  user's words.
- **No double charge.** A run with an active Tripo task refuses a second submit.
  An ambiguous failure is recorded as unknown and is never retried automatically.
- **No fake completion.** Status is recomputed from files and hashes every time; the
  plugin never writes "complete", and a downloaded model is only a *candidate* until
  someone locks it.
- **No invented facts.** Unseen or occluded parts must be recorded as unknown; they may
  not be described as observed.

## Limitations

- One photo, one object. Multi-view reconstruction is not implemented.
- View names are camera positions (`front` = camera at -Y), not the object's own front.
  Tripo does not guarantee which way a model faces, so check the sheet against the photo.
- The constraint prompt never reaches Tripo's image API; it is a review artifact.
  The card is **not** a reconstruction input.
- Locking records that a human accepted these bytes (`quality_status: USER_ACCEPTED`).
  It is not a quality score and not a print-readiness claim.
- No G-code and no slicer profiles. The STL is exported at the size you declare and
  the report says whether the mesh is a closed shell; an open shell is labelled as one.
- Drawing dimensions are *derived* from your declared size, never measured. The sheet
  says so; it is not a manufacturing document.
- The web page inlines three.js (MIT) and, up to 18 MB, the model itself, so it opens
  offline. Above that the model sits next to it and the page needs a local server —
  it says so on screen.
- Prompt Card needs Python 3 with Pillow. Without it, everything except the card works.

## Requirements

- DeepSeek Harness `>=0.2.0 <0.4.0` (declared in `engines.dsh`)
- Node 20+ (the host provides it)
- Python 3 + Pillow — only for the Prompt Card and the contact sheet
- Blender 4.x/5.x — only for the six views (the tool refuses instead of skipping)
- A Tripo account with credits — only for generation

## License

MIT.
