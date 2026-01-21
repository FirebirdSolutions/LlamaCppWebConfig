#!/usr/bin/env node
/**
 * Parses LLAMA-CLI-REFERENCE.md and generates JavaScript options array
 * Usage: node parse-args.js [--json] [--update]
 *   --json   Output raw JSON instead of JS
 *   --update Update index.html directly
 */

const fs = require('fs');
const path = require('path');

// Domain mappings - categorize flags into logical groups
const DOMAIN_RULES = [
    { domain: 'Model', patterns: [/^-m$/, /--model$/, /--hf/, /-hf/, /--lora/, /--control-vector/, /--docker-repo/, /-dr$/, /-mu$/] },
    { domain: 'GPU / Hardware', patterns: [/--gpu/, /-ngl/, /-sm$/, /-ts$/, /-mg$/, /-dev/, /--device/, /--mlock/, /--mmap/, /--split/, /--tensor/, /--main-gpu/, /--fit/, /-fit/, /--op-offload/, /--repack/, /-nr$/, /--no-host/, /-dio/, /--direct/, /-cmoe/, /-ncmoe/, /--n-cpu-moe$/] },
    { domain: 'CPU / Threading', patterns: [/^-t$/, /-tb$/, /--threads/, /--cpu/, /-C$/, /-Cr/, /-Cb/, /--numa/, /--prio/, /--poll/] },
    { domain: 'Context / Memory', patterns: [/^-c$/, /--ctx/, /^-b$/, /--batch/, /-ub$/, /--ubatch/, /-fa$/, /--flash/, /--cache-type/, /-ctk/, /-ctv/, /--kv-offload/, /-kvo/, /--keep$/, /--swa/, /--defrag/, /-dt$/, /--kv-unified/, /-kvu$/] },
    { domain: 'RoPE / Context Scaling', patterns: [/--rope/, /--yarn/] },
    { domain: 'Sampling', patterns: [/--temp/, /--top-/, /--min-p/, /^-s$/, /--seed/, /--repeat/, /--presence/, /--frequency/, /--mirostat/, /--sampler/, /--sampling/, /--typical/, /--xtc/, /--dynatemp/, /--logit-bias/, /^-l$/, /--adaptive/, /--top-nsigma/, /--backend-sampling/, /-bs$/] },
    { domain: 'DRY Sampling', patterns: [/--dry-/] },
    { domain: 'Speculative Decoding', patterns: [/--draft/, /-md$/, /-ngld/, /-cd$/, /--model-draft/, /--spec-replace/, /-ctkd/, /-ctvd/, /-devd/, /-otd$/, /-cmoed/, /-ncmoed/, /--gpt-oss/, /--vision-gemma/, /--n-gpu-layers-draft/, /--n-cpu-moe-draft/, /--fim-qwen/] },
    { domain: 'Chat / Conversation', patterns: [/-cnv/, /--conversation/, /-sys/, /--system/, /--chat-template/, /--reasoning/, /-st$/, /--single-turn/, /^-r$/, /--reverse-prompt/, /--jinja/, /^-p$/, /--prompt/, /--prefill-assistant/] },
    { domain: 'Multimodal', patterns: [/-mm/, /--mmproj/, /--image/, /--audio/] },
    { domain: 'Generation', patterns: [/^-n$/, /--predict/, /--grammar/, /^-j$/, /-jf$/, /--json-schema/, /--ignore-eos/] },
    { domain: 'Logging / Debug', patterns: [/^-v$/, /--verbose/, /--log/, /-lv$/, /--perf/, /--check-tensors/, /--show-timings/] },
    { domain: 'Input / Output', patterns: [/^-f$/, /--file/, /-bf$/, /--binary/, /^-e$/, /--escape/, /--display/, /-co$/, /--color/, /--simple-io/, /-sp$/, /--special/, /-mli$/, /--multiline/] },
    { domain: 'Cache / Checkpoints', patterns: [/--cache-list/, /-cl$/, /--ctx-checkpoints/, /-cram$/, /--cache-ram/, /--context-shift/, /--cache-reuse/] },
    { domain: 'Server', patterns: [/--host/, /--port/, /--api-key/, /--ssl/, /--timeout/, /-to$/, /--metrics/, /--slots/, /--embedding/, /--rerank/, /--webui/, /--path$/, /--api-prefix/, /-np$/, /--parallel/, /--cont-batching/, /-cb$/, /--alias/, /^-a$/, /--warmup/, /--pooling/, /--props/, /--slot-/, /--media-path/, /--models-/, /--threads-http/, /--sleep-idle/, /--lora-init/] },
    { domain: 'Misc', patterns: [/--override-kv/, /-ot$/, /--offline/, /--license/, /--version/, /^-h$/, /--help/, /--completion-bash/, /--list-devices/, /--verbose-prompt/, /--spm-infill/, /--embd-gemma/] },
];

// Detect value type from description and value hint
function detectType(flag, desc, valueHint) {
    const descLower = desc.toLowerCase();

    // Boolean flags (no value hint or specific patterns)
    if (!valueHint || valueHint === '') {
        return { type: 'bool' };
    }

    // Select types - look for explicit options in description
    const selectPatterns = [
        /one of[:\s]+([^(]+)/i,
        /\{([^}]+)\}/,
        /allowed values?:\s*([^(]+)/i,
        /'([^']+)'[,\s]+(?:or\s+)?'([^']+)'(?:[,\s]+(?:or\s+)?'([^']+)')?/,
    ];

    for (const pattern of selectPatterns) {
        const match = desc.match(pattern);
        if (match) {
            let choices = [];
            if (match[1] && match[1].includes(',')) {
                choices = match[1].split(',').map(s => s.trim().replace(/['"]/g, ''));
            } else if (match[2]) {
                // Multiple capture groups
                choices = [match[1], match[2], match[3]].filter(Boolean).map(s => s.trim().replace(/['"]/g, ''));
            }
            if (choices.length > 1) {
                return { type: 'select', choices };
            }
        }
    }

    // Specific known selects
    if (flag.includes('split-mode') || flag.includes('-sm')) {
        return { type: 'select', choices: ['none', 'layer', 'row'] };
    }
    if (flag.includes('cache-type') || flag.includes('-ctk') || flag.includes('-ctv')) {
        return { type: 'select', choices: ['f32', 'f16', 'bf16', 'q8_0', 'q4_0', 'q4_1', 'iq4_nl', 'q5_0', 'q5_1'] };
    }
    if (flag.includes('flash-attn') || flag.includes('-fa')) {
        return { type: 'select', choices: ['auto', 'on', 'off'] };
    }
    if (flag.includes('mirostat') && !flag.includes('lr') && !flag.includes('ent')) {
        return { type: 'select', choices: ['0', '1', '2'] };
    }
    if (flag.includes('numa')) {
        return { type: 'select', choices: ['distribute', 'isolate', 'numactl'] };
    }
    if (flag.includes('rope-scaling')) {
        return { type: 'select', choices: ['none', 'linear', 'yarn'] };
    }
    if (flag.includes('reasoning-format')) {
        return { type: 'select', choices: ['none', 'deepseek', 'deepseek-legacy'] };
    }

    // Number type
    if (valueHint === 'N' || valueHint === 'P' || /^\d/.test(valueHint) || descLower.includes('number of') || descLower.includes('default:')) {
        return { type: 'number' };
    }

    // String type (paths, URLs, etc)
    return { type: 'string' };
}

// Extract default value from description
function extractDefault(desc) {
    const match = desc.match(/\(default:\s*([^)]+)\)/i);
    if (match) {
        let val = match[1].trim();
        // Clean up default values - extract just the primary value
        // e.g., "0, 0 = loaded from model" -> "0"
        // e.g., "-1, -1 = infinity" -> "-1"
        // e.g., "0.8" -> "0.8"
        const primaryMatch = val.match(/^(-?\d+\.?\d*|'[^']*'|"[^"]*"|[a-z]+)/i);
        if (primaryMatch) {
            return primaryMatch[1].replace(/['"]/g, '');
        }
        return val;
    }
    return null;
}

// Extract env var from description
function extractEnv(desc) {
    const match = desc.match(/\(env:\s*([^)]+)\)/i);
    if (match) {
        return match[1].trim();
    }
    return null;
}

// Assign domain based on flag patterns
function assignDomain(flag) {
    for (const rule of DOMAIN_RULES) {
        for (const pattern of rule.patterns) {
            if (pattern.test(flag)) {
                return rule.domain;
            }
        }
    }
    return 'Other';
}

// Parse a markdown table row
function parseTableRow(row) {
    // Handle escaped pipes in the row before splitting
    // Replace \| with a placeholder, split, then restore
    const placeholder = '\x00PIPE\x00';
    const escapedRow = row.replace(/\\\|/g, placeholder);

    // Split by | and clean up
    const cells = escapedRow.split('|').map(c => c.trim().replace(new RegExp(placeholder, 'g'), '|')).filter(c => c);
    if (cells.length < 2) return null;

    const [argCell, descCell] = cells;

    // Parse argument cell - extract flags and value hint
    // Format: `-flag, --long-flag VALUE_HINT` or `-flag, --long-flag`
    const argMatch = argCell.match(/`([^`]+)`/g);
    if (!argMatch) return null;

    const fullArg = argMatch.map(a => a.replace(/`/g, '')).join(', ');

    // Extract individual flags
    const flagParts = fullArg.split(/,\s*/);
    const flags = [];
    let valueHint = '';

    for (const part of flagParts) {
        const tokens = part.trim().split(/\s+/);
        const flag = tokens[0];
        // Only add valid flags (start with -)
        if (flag.startsWith('-')) {
            flags.push(flag);
        }
        if (tokens.length > 1 && !tokens[1].startsWith('-')) {
            valueHint = tokens.slice(1).join(' ');
        }
    }

    // Skip if no valid flags found
    if (flags.length === 0) return null;

    // Extract "more info" URL if present
    const moreInfoMatch = descCell.match(/\[\(more info\)\]\(([^)]+)\)/i);
    const moreInfoUrl = moreInfoMatch ? moreInfoMatch[1] : null;

    // Clean description - convert <br/> to spaces, strip HTML
    let desc = descCell
        .replace(/<br\/?>/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Remove markdown links but keep text
        .replace(/<[^>]+>/g, '') // Remove HTML tags
        .trim();

    // Get primary flag (prefer short form, then non-negated, then longest for uniqueness)
    const shortFlags = flags.filter(f => f.length <= 4 && !f.includes('--no-'));
    const nonNegatedFlags = flags.filter(f => !f.startsWith('--no-') && !f.startsWith('-n'));
    let primaryFlag;
    if (shortFlags.length > 0) {
        primaryFlag = shortFlags[0];
    } else if (nonNegatedFlags.length > 0) {
        // Prefer non-negated form
        primaryFlag = nonNegatedFlags.reduce((a, b) => a.length <= b.length ? a : b);
    } else {
        primaryFlag = flags.reduce((a, b) => a.length >= b.length ? a : b);
    }

    const typeInfo = detectType(primaryFlag, desc, valueHint);
    const defaultVal = extractDefault(desc);
    const env = extractEnv(desc);
    const domain = assignDomain(primaryFlag);

    // Clean description - remove env, default, and "more info" text for cleaner display
    desc = desc
        .replace(/\(env:\s*[^)]+\)/g, '')
        .replace(/\(default:\s*[^)]+\)/g, '')
        .replace(/\(more info\)/gi, '')
        .trim();

    // Truncate very long descriptions
    if (desc.length > 200) {
        desc = desc.substring(0, 197) + '...';
    }

    return {
        flag: primaryFlag,
        allFlags: flags,
        valueHint,
        desc,
        ...typeInfo,
        default: defaultVal,
        env,
        domain,
        moreInfoUrl,
    };
}

// Parse the markdown file
function parseMarkdown(content) {
    const lines = content.split('\n');
    const options = [];
    let currentSection = 'Common params';
    let inTable = false;

    for (const line of lines) {
        // Track sections
        if (line.startsWith('### ')) {
            currentSection = line.replace('### ', '').trim();
            inTable = false;
            continue;
        }

        // Skip table header rows
        if (line.includes('| Argument |') || line.match(/^\|\s*-+\s*\|/)) {
            inTable = true;
            continue;
        }

        // Parse table rows
        if (inTable && line.startsWith('|')) {
            const opt = parseTableRow(line);
            if (opt) {
                opt.section = currentSection;
                options.push(opt);
            }
        }
    }

    // Filter out --no-* variants when positive form exists
    // (they'll be handled as toggle options in the UI)
    const allFlags = new Set(options.flatMap(o => o.allFlags));
    const filtered = options.filter(opt => {
        const primary = opt.flag;
        // If this is a --no-* flag, check if positive form exists
        if (primary.startsWith('--no-')) {
            const positive = primary.replace('--no-', '--');
            if (allFlags.has(positive)) {
                return false; // Skip, positive form exists
            }
        }
        return true;
    });

    return filtered;
}

// Domain ordering - most important first
const DOMAIN_ORDER = [
    'Model',
    'GPU / Hardware',
    'Context / Memory',
    'Sampling',
    'Generation',
    'Chat / Conversation',
    'Server',
    'Speculative Decoding',
    'DRY Sampling',
    'RoPE / Context Scaling',
    'Multimodal',
    'CPU / Threading',
    'Input / Output',
    'Logging / Debug',
    'Cache / Checkpoints',
    'Misc',
    'Other',
];

// Group options by domain
function groupByDomain(options) {
    const domains = {};

    for (const opt of options) {
        if (!domains[opt.domain]) {
            domains[opt.domain] = [];
        }
        domains[opt.domain].push(opt);
    }

    // Convert to array format, sorted by DOMAIN_ORDER
    const result = [];
    for (const name of DOMAIN_ORDER) {
        if (domains[name]) {
            result.push({
                name,
                collapsed: !['Model', 'GPU / Hardware', 'Context / Memory', 'Sampling'].includes(name),
                options: domains[name].map(o => ({
                    flag: o.flag,
                    aliases: o.allFlags.filter(f => f !== o.flag),
                    desc: o.desc,
                    type: o.type,
                    ...(o.choices && { choices: o.choices }),
                    ...(o.default && { default: o.default }),
                    ...(o.env && { env: o.env }),
                    ...(o.type === 'string' && { placeholder: o.valueHint || '' }),
                    ...(o.moreInfoUrl && { moreInfoUrl: o.moreInfoUrl }),
                    enabled: false,
                    value: o.default || '',
                }))
            });
            delete domains[name];
        }
    }

    // Add any remaining domains not in the order list
    for (const [name, opts] of Object.entries(domains)) {
        result.push({
            name,
            collapsed: true,
            options: opts.map(o => ({
                flag: o.flag,
                aliases: o.allFlags.filter(f => f !== o.flag),
                desc: o.desc,
                type: o.type,
                ...(o.choices && { choices: o.choices }),
                ...(o.default && { default: o.default }),
                ...(o.env && { env: o.env }),
                ...(o.type === 'string' && { placeholder: o.valueHint || '' }),
                ...(o.moreInfoUrl && { moreInfoUrl: o.moreInfoUrl }),
                enabled: false,
                value: o.default || '',
            }))
        });
    }

    return result;
}

// Escape string for JavaScript single-quoted string
function escapeJS(str) {
    if (!str) return '';
    return str
        .replace(/\\/g, '\\\\')  // Escape backslashes first
        .replace(/'/g, "\\'")     // Then escape single quotes
        .replace(/\n/g, ' ')      // Replace newlines with spaces
        .replace(/\r/g, '');      // Remove carriage returns
}

// Generate JavaScript code
function generateJS(domains) {
    const indent = '                    ';
    let js = 'domains: [\n';

    for (const domain of domains) {
        js += `${indent}{\n`;
        js += `${indent}    name: '${escapeJS(domain.name)}',\n`;
        js += `${indent}    collapsed: ${domain.collapsed},\n`;
        js += `${indent}    options: [\n`;

        for (const opt of domain.options) {
            js += `${indent}        { `;
            js += `flag: '${escapeJS(opt.flag)}', `;
            if (opt.aliases && opt.aliases.length > 0) {
                js += `aliases: [${opt.aliases.map(a => `'${escapeJS(a)}'`).join(', ')}], `;
            }
            js += `desc: '${escapeJS(opt.desc)}', `;
            js += `type: '${opt.type}'`;

            if (opt.choices) {
                js += `, choices: [${opt.choices.map(c => `'${escapeJS(c)}'`).join(', ')}]`;
            }
            if (opt.default) {
                js += `, default: '${escapeJS(opt.default)}'`;
            }
            if (opt.env) {
                js += `, env: '${escapeJS(opt.env)}'`;
            }
            if (opt.placeholder) {
                js += `, placeholder: '${escapeJS(opt.placeholder)}'`;
            }
            if (opt.moreInfoUrl) {
                js += `, moreInfoUrl: '${escapeJS(opt.moreInfoUrl)}'`;
            }

            js += `, enabled: false, value: '${escapeJS(opt.default || '')}' },\n`;
        }

        js += `${indent}    ]\n`;
        js += `${indent}},\n`;
    }

    js += `${indent}]`;
    return js;
}

// Main
function main() {
    const args = process.argv.slice(2);
    const outputJson = args.includes('--json');
    const updateHtml = args.includes('--update');

    // Parse CLI reference
    const cliPath = path.join(__dirname, 'LLAMA-CLI-REFERENCE.md');
    if (!fs.existsSync(cliPath)) {
        console.error('Error: LLAMA-CLI-REFERENCE.md not found');
        console.error('Download from: https://github.com/ggml-org/llama.cpp/blob/master/tools/cli/README.md');
        process.exit(1);
    }
    const cliContent = fs.readFileSync(cliPath, 'utf-8');
    const cliOptions = parseMarkdown(cliContent);

    // Parse Server reference (optional)
    const serverPath = path.join(__dirname, 'LLAMA-SERVER-REFERENCE.md');
    let serverOptions = [];
    if (fs.existsSync(serverPath)) {
        const serverContent = fs.readFileSync(serverPath, 'utf-8');
        serverOptions = parseMarkdown(serverContent);
        console.error(`Parsed ${serverOptions.length} server options`);
    }

    // Merge options - server options that don't exist in CLI
    const cliFlags = new Set(cliOptions.flatMap(o => o.allFlags));
    const uniqueServerOptions = serverOptions.filter(opt => {
        // Keep if none of its flags exist in CLI
        return !opt.allFlags.some(f => cliFlags.has(f));
    });

    const options = [...cliOptions, ...uniqueServerOptions];
    const domains = groupByDomain(options);

    console.error(`Parsed ${options.length} options across ${domains.length} domains`);

    if (outputJson) {
        console.log(JSON.stringify(domains, null, 2));
    } else if (updateHtml) {
        // Update index.html with new domains
        const htmlPath = path.join(__dirname, 'index.html');
        let html = fs.readFileSync(htmlPath, 'utf-8');

        const js = generateJS(domains);

        // Replace the domains array in the HTML
        const startMarker = 'domains: [';
        // Try getOutput first (new structure), then buildCommand (old structure)
        let endMarker = '],\n\n                getOutput()';
        let endIdx = html.indexOf(endMarker);
        if (endIdx === -1) {
            endMarker = '],\n\n                buildCommand()';
            endIdx = html.indexOf(endMarker);
        }

        const startIdx = html.indexOf(startMarker);

        if (startIdx === -1 || endIdx === -1) {
            console.error('Error: Could not find domains array in index.html');
            console.error('Looking for startMarker at:', startIdx);
            console.error('Looking for endMarker at:', endIdx);
            process.exit(1);
        }

        // Replace from start of 'domains: [' up to and including '],'
        // The generated js includes 'domains: [...' and ends with ']'
        // We keep ',\n\n                buildCommand()' from the endMarker
        html = html.substring(0, startIdx) + js + html.substring(endIdx + 1); // +1 to skip the ']' in endMarker
        fs.writeFileSync(htmlPath, html);
        console.error('Updated index.html');
    } else {
        // Output JS format
        console.log(generateJS(domains));
    }
}

main();
