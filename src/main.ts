import './style.css';
import { Input } from './engine/input';
import { GameLoop } from './engine/loop';
import { DrivingGame } from './game/drivingGame';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) {
  throw new Error('Canvas #game not found');
}

const input = new Input();
const game = new DrivingGame(canvas, input);

(
  window as unknown as { __NEON_APEX_STATS__?: () => ReturnType<DrivingGame['getRenderStats']> }
).__NEON_APEX_STATS__ = () => game.getRenderStats();

function resize() {
  game.resize(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', resize);
resize();

const loop = new GameLoop({
  update: (dt) => game.update(dt),
  render: (fps) => game.render(fps),
});

loop.start();
