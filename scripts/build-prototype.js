// Builds a single-file clickable prototype (docs/prototype.html) from the real front end plus the mock API.
const fs = require('fs');
const path = require('path');
const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PawPact prototype</title>
<meta name="claude:search" content="Clickable prototype of PawPact, a cute habit tracker for friend groups. Sign up, log a check-in with a photo, browse the pack feed, react or flag a proof, and see the weekly leaderboard and a metrics dashboard. Soft pastel look with cat and dog mascots; sample data only.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800;900&display=swap" rel="stylesheet">
<style>
${pub('styles.css')}
</style>
</head>
<body>
<div id="app"></div>
<script>window.PAWPACT_DEMO = true;</script>
<script>${pub('mascots.js')}</script>
<script>${pub('mock.js')}</script>
<script>${pub('app.js')}</script>
</body>
</html>
`;
const out = path.join(__dirname, '..', 'docs', 'prototype.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${Math.round(html.length / 1024)} KB)`);
