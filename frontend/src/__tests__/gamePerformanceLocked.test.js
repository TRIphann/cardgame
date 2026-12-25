import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

// Resolve relative to this test file so the suite passes on any machine/CI
// (a hardcoded absolute path only worked on the original dev laptop).
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

describe('Step 7 locked — game route performance & lobby code', () => {
  it('App.jsx sets body[data-route] on route changes', () => {
    const app = read('app/App.jsx');
    expect(app).toContain('data-route');
    expect(app).toContain('location.pathname');
  });

  it('global CSS kills ambient/landing/lobby animations only on game route', () => {
    const css = read('shared/styles/global.css');
    expect(css).toContain('data-route="game"');
  });

  it('game.css and animations.css contain zero blur filters', () => {
    expect(read('pages/styles/game.css')).not.toContain('blur(');
    expect(read('pages/styles/animations.css')).not.toContain('blur(');
  });

  it('game.css contains zero infinite animations', () => {
    expect(read('pages/styles/game.css')).not.toContain('infinite');
  });

  it('LobbyPage hides the room code by default behind the eye toggle', () => {
    const lobby = read('pages/lobby/LobbyPage.jsx');
    // Hidden by default: dots placeholder + eye toggle button.
    expect(lobby).toContain('••••••');
    expect(lobby).toContain('code-visibility');
    expect(lobby).toContain('setCodeVisible');
    expect(lobby).toMatch(/useState\(false\)[\s\S]*codeVisible/);
  });

  it('GamePage mirrors 5s Nope window and 3s Future peek', () => {
    const gp = read('pages/game/GamePage.jsx');
    expect(gp).toMatch(/NOPE_WINDOW_MS\s*=\s*5_000/);
    expect(gp).toMatch(/FUTURE_PEEK_MS\s*=\s*3_000/);
  });
});
