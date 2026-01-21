# llama.cpp Command Builder

A single-page web tool for building llama.cpp CLI and server command strings.

## Features

- **211 CLI/Server options** organized into 17 logical domains
- **Preset configurations** for common use cases (Quick Chat, Max Quality, Low VRAM, Multi-GPU, Speculative)
- **Real-time command generation** as you toggle options
- **Import existing commands** - paste CLI commands or Docker Compose YAML
- **Multiple output formats** - Bash, Windows CMD, PowerShell, one-line
- **Export tabs** - Command, Environment Variables, Dockerfile
- **Search** - filter options by keyword
- **Copy to clipboard** with one click
- Environment variable hints for each option
- No build step - just open `index.html` in your browser

## Usage

1. Open `index.html` in any modern browser
2. Select a preset or manually toggle options
3. Fill in values for enabled options
4. Copy the generated command

### Importing Existing Commands

Click "Import" to paste an existing command. Supports:
- CLI commands: `llama-cli -m model.gguf -c 4096 -ngl auto`
- Docker Compose YAML command arrays
- Multi-line commands with `\`, `` ` ``, or `^` continuations

## Updating CLI Options

The options are parsed from the official llama.cpp references. To update:

1. Download the latest references from llama.cpp:
   - `LLAMA-CLI-REFERENCE.md` from [tools/cli/README.md](https://github.com/ggml-org/llama.cpp/blob/master/tools/cli/README.md)
   - `LLAMA-SERVER-REFERENCE.md` from [tools/server/README.md](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
2. Run: `node parse-args.js --update`

This will regenerate the options in `index.html`.

## Files

- `index.html` - The tool (Alpine.js + Tailwind CSS)
- `parse-args.js` - Parser script to extract options from markdown
- `LLAMA-CLI-REFERENCE.md` - CLI source reference
- `LLAMA-SERVER-REFERENCE.md` - Server source reference

## Tech Stack

- Alpine.js (~15kb) for reactivity
- Tailwind CSS via CDN
- No build process, no dependencies to install
