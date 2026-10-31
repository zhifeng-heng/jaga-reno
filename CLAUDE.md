@AGENTS.md

## Commits

Every commit in this repo uses this format (template in `.gitmessage`):

```
<Area>: <short summary>

<One-line intro ending with a colon>:
- <single-line bullet>
- <single-line bullet>

Co-Authored-By: <attribution line, when an AI assistant helped>
```

- `<Area>` is the part of the app the change is about, e.g. `Guided tour`, `AI assistant`, `Photo mode`, `2D plan`.
- Bullets are one line each, no wrapped continuation lines.
- Author: Heng Zhi Feng <heng.zhifeng@outlook.com>.
- Never commit `.env*`, `.data/` (AI spend ledger) or anything under `ai-photo/.venv`; `.gitignore` covers them.
