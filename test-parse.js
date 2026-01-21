const fs = require('fs');
const md = fs.readFileSync('LLAMA-CLI-REFERENCE.md', 'utf-8');

// Find the flash-attn line
const lines = md.split('\n');
const flashLine = lines.find(l => l.includes('flash-attn'));
console.log('Flash line:', flashLine);
console.log();

// Parse it like the main parser does
const cells = flashLine.split('|').map(c => c.trim()).filter(c => c);
console.log('Cells:', cells);
console.log();

// Extract backtick content
const argMatch = cells[0].match(/`([^`]+)`/g);
console.log('argMatch:', argMatch);
