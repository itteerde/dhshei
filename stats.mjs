import { execSync } from 'node:child_process';
import fs from 'node:fs';

// 1. Get all non-ignored, non-binary files using Git.
// -I skips binary files, --cached uses tracked files, --exclude-standard respects .gitignore
// Note: We use `git ls-files` combined with a null-byte check for 100% reliability across platforms.
const raw = execSync('git ls-files -z', { maxBuffer: 50 * 1024 * 1024 });
const files = raw.toString('utf8').split('\0').filter(Boolean);

let totalFiles = 0;
let totalLines = 0;
let totalWords = 0;
let totalChars = 0;

for (const file of files) {
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;

    const buffer = fs.readFileSync(file);

    // Skip binary files: Git and ripgrep detect binaries by checking for a NULL byte (0x00)
    // in the first 8000 bytes.
    const sample = buffer.subarray(0, 8000);
    if (sample.includes(0)) continue;

    const text = buffer.toString('utf8');

    totalFiles++;
    // Count lines (empty files have 0 lines; trailing newline doesn't add an extra phantom line)
    totalLines += text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length - (text.endsWith('\n') ? 1 : 0);
    // Count words (non-whitespace sequences)
    const words = text.match(/\S+/g);
    totalWords += words ? words.length : 0;
    // Count characters
    totalChars += text.length;
}

console.log({
    files: totalFiles,
    lines: totalLines,
    words: totalWords,
    characters: totalChars,
});
