// Platform posting functions for AI Influencer Studio
// Uses the existing automation backend functions

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// Import the automation config and functions (simplified version)
const AUTOMATION_DIR = path.join(__dirname, '..', 'ai-influencer-automation');

function loadConfig() {
  try {
    const cfgPath = path.join(process.env.APPDATA || 'C:\\Users\\gaura', 'ai-influencer-automation', 'config.yaml');
    return require(cfgPath);
  } catch (e) {
    console.error('Failed to load config:', e);
    return {};
  }
}

// Wrapper for meta API publish (Instagram/Facebook/Threads)
async function publishMeta(cfg, mediaPath, caption) {
  const script = path.join(AUTOMATION_DIR, 'node_modules', '.bin', 'node');
  const args = [
    path.join(AUTOMATION_DIR, 'node_modules', '@ai-influencer-automation', 'dist', 'meta_api.js'),
    '--publish',
    '--media', mediaPath,
    '--caption', caption,
    '--config', JSON.stringify(cfg)
  ];
  
  return new Promise((resolve) => {
    const proc = spawn(script, args, { stdio: 'inherit' });
    proc.on('exit', (code, signal) => {
      resolve({ ok: code === 0, code, signal });
    });
  });
}

// X/Twitter posting
async function publishX(cfg, mediaPath, caption) {
  const script = path.join(AUTOMATION_DIR, 'node_modules', '.bin', 'node');
  const args = [
    path.join(AUTOMCAUTION_DIR, 'node_modules', '@ai-influencer-automation', 'dist', 'x_post.js'),
    '--media', mediaPath,
    '--caption', caption.slice(0, 250), // X limit
    '--config', JSON.stringify(cfg)
  ];
  
  return new Promise((resolve) => {
    const proc = spawn(script, args, { stdio: 'inherit' });
    proc.on('exit', (code) => resolve({ ok: code === 0, code }));
  });
}

// Snapchat posting (best effort)
async function publishSnapchat(cfg, mediaPath, caption) {
  const script = path.join(AUTOMATION_DIR, 'node_modules', '.bin', 'node');
  const args = [
    path.join(AUTOMATION_DIR, 'node_modules', '@ai-influencer-automation', 'dist', 'snapchat_post.js'),
    '--media', mediaPath,
    '--caption', caption.slice(0, 200), // Snapchat limit
    '--config', JSON.stringify(cfg)
  ];
  
  return new Promise((resolve) => {
    const proc = spawn(script, args, { stdio: 'inherit' });
    proc.on('exit', (code) => resolve({ ok: code === 0, code }));
  });
}

// Export all platform functions
module.exports = {
  publishMeta,
  publishX,
  publishSnapchat,
  loadConfig
};