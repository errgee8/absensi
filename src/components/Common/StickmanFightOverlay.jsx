import React, { useEffect, useRef } from 'react';

const COLORS = ['#38bdf8', '#fb7185', '#fbbf24', '#34d399', '#c084fc', '#f97316'];
const WEAPONS = ['fist', 'sword', 'staff', 'hammer', 'dual'];
const SUPERPOWERS = ['BEAM', 'TELEPORT', 'METEOR', 'DASH', 'AURA'];
const HIT_WORDS = ['POW!', 'BAM!', 'CLANG!', 'ZAP!', 'BOOM!', 'FLASH!', 'SUPER!'];

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export default function StickmanFightOverlay() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const sparks = [];
    const popups = [];
    const beams = [];
    const shockwaves = [];
    const afterimages = [];

    const createFighter = (side, color) => ({
      x: side === 0 ? Math.max(40, width * 0.25) : Math.min(width - 40, width * 0.75),
      y: height - 10,
      vx: 0,
      vy: 0,
      dir: side === 0 ? 1 : -1,
      surface: 'FLOOR', // 'FLOOR' | 'LEFT_WALL' | 'RIGHT_WALL'
      color,
      weapon: pickRandom(WEAPONS),
      weaponTimer: 180 + Math.floor(Math.random() * 180),
      state: 'RUN', // 'RUN' | 'ATTACK' | 'HIT' | 'SUPER' | 'AIR'
      attackType: 'PUNCH',
      superType: null,
      auraTimer: 0,
      timer: 0,
      superCooldown: 140 + Math.floor(Math.random() * 160),
      phase: Math.random() * Math.PI * 2
    });

    const c1 = pickRandom(COLORS);
    const c2 = pickRandom(COLORS.filter((c) => c !== c1));
    const fighters = [createFighter(0, c1), createFighter(1, c2)];

    const spawnSparks = (x, y, color, count = 7, forceWord = null) => {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.6 + Math.random() * 3.8;
        sparks.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1,
          life: 1,
          color
        });
      }
      if (forceWord || Math.random() < 0.35) {
        popups.push({
          x,
          y: y - 14,
          text: forceWord || pickRandom(HIT_WORDS),
          life: 1,
          color
        });
      }
    };

    const drawWeapon = (f, handX, handY, d) => {
      ctx.save();
      ctx.lineWidth = 2.2;
      if (f.weapon === 'sword') {
        ctx.strokeStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.lineTo(handX + d * 15, handY - 7);
        ctx.stroke();
      } else if (f.weapon === 'staff') {
        ctx.strokeStyle = '#fde68a';
        ctx.beginPath();
        ctx.moveTo(handX - d * 7, handY + 7);
        ctx.lineTo(handX + d * 17, handY - 9);
        ctx.stroke();
      } else if (f.weapon === 'hammer') {
        ctx.strokeStyle = '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.lineTo(handX + d * 13, handY - 5);
        ctx.stroke();
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(handX + d * 11 - 3, handY - 10, 7, 8);
      } else if (f.weapon === 'dual') {
        ctx.strokeStyle = '#67e8f9';
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.lineTo(handX + d * 10, handY - 5);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawStickman = (f, t, alphaOverride = null) => {
      ctx.save();
      ctx.translate(f.x, f.y);
      if (f.surface === 'LEFT_WALL') {
        ctx.rotate(Math.PI / 2);
      } else if (f.surface === 'RIGHT_WALL') {
        ctx.rotate(-Math.PI / 2);
      }

      const d = f.dir;
      ctx.strokeStyle = f.color;
      ctx.fillStyle = f.color;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = alphaOverride ?? 0.72;

      // Aura glow when powered up
      if (f.auraTimer > 0 && alphaOverride === null) {
        ctx.save();
        ctx.globalAlpha = 0.25 + Math.sin(t * 0.4) * 0.1;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, -18, 22 + Math.sin(t * 0.35) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const lean = f.state === 'RUN' ? d * 4 : f.state === 'HIT' ? -d * 5 : 0;
      const hipX = 0;
      const hipY = -14;
      const shoulderX = lean;
      const shoulderY = -27;
      const headX = shoulderX + lean * 0.35;
      const headY = shoulderY - 7;

      // Head
      ctx.beginPath();
      ctx.arc(headX, headY, 5, 0, Math.PI * 2);
      ctx.stroke();

      // Headband
      ctx.beginPath();
      ctx.moveTo(headX - d * 4, headY - 1);
      ctx.lineTo(headX - d * 11, headY - 3 + Math.sin(t * 0.28 + f.phase) * 2.5);
      ctx.stroke();

      // Torso
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.lineTo(hipX, hipY);
      ctx.stroke();

      // Legs
      const stride = f.state === 'RUN' ? Math.sin(t * 0.38 + f.phase) * 8 : 5;
      if (f.state === 'ATTACK' && f.attackType === 'KICK') {
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX - d * 4, 0);
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX + d * 16, hipY - 5);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX + stride, 0);
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX - stride, 0);
        ctx.stroke();
      }

      // Arms + Weapon
      if (f.state === 'ATTACK' || f.state === 'SUPER') {
        const reach = f.attackType === 'UPPERCUT' ? -10 : 0;
        const handX = shoulderX + d * 16;
        const handY = shoulderY + reach;
        ctx.beginPath();
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(handX, handY);
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(shoulderX - d * 6, shoulderY + 6);
        ctx.stroke();
        drawWeapon(f, handX, handY, d);
      } else {
        const swing = f.state === 'RUN' ? Math.cos(t * 0.38 + f.phase) * 6 : 3;
        const handX = shoulderX + d * 7 + swing;
        const handY = shoulderY + 7;
        ctx.beginPath();
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(handX, handY);
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(shoulderX - d * 5 - swing, shoulderY + 8);
        ctx.stroke();
        drawWeapon(f, handX, handY, d);
      }

      ctx.restore();
    };

    let tick = 0;
    const step = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);
      const groundY = height - 10;
      const leftWallX = 12;
      const rightWallX = width - 12;

      const pairs = [
        [fighters[0], fighters[1]],
        [fighters[1], fighters[0]]
      ];

      for (const [f, opp] of pairs) {
        f.timer = Math.max(0, f.timer - 1);
        f.auraTimer = Math.max(0, f.auraTimer - 1);
        f.superCooldown = Math.max(0, f.superCooldown - 1);
        f.weaponTimer -= 1;

        // Randomly swap weapon continuously!
        if (f.weaponTimer <= 0) {
          const otherWeapons = WEAPONS.filter((w) => w !== f.weapon);
          f.weapon = pickRandom(otherWeapons);
          f.weaponTimer = 170 + Math.floor(Math.random() * 200);
          spawnSparks(f.x, f.y - 18, '#fde047', 4);
        }

        // Motion & wall-climbing physics
        if (f.surface === 'FLOOR') {
          f.x += f.vx;
          f.y += f.vy;
          if (f.y < groundY || f.vy < 0) {
            f.vy += 0.52;
            if (f.y >= groundY) {
              f.y = groundY;
              f.vy = 0;
              if (f.state === 'AIR') f.state = 'RUN';
            }
          } else {
            f.vx *= 0.85;
          }

          // Transition to climbing Left/Right walls!
          if (f.x <= leftWallX + 4 && (Math.random() < 0.08 || opp.surface === 'LEFT_WALL')) {
            f.surface = 'LEFT_WALL';
            f.x = leftWallX;
            f.vx = 0;
            f.vy = -3.2;
          } else if (f.x >= rightWallX - 4 && (Math.random() < 0.08 || opp.surface === 'RIGHT_WALL')) {
            f.surface = 'RIGHT_WALL';
            f.x = rightWallX;
            f.vx = 0;
            f.vy = -3.2;
          } else {
            f.x = Math.max(leftWallX, Math.min(rightWallX, f.x));
          }
        } else {
          // Climbing on LEFT_WALL or RIGHT_WALL
          f.y += f.vy;
          f.vy *= 0.9;
          const minClimbY = Math.max(80, height * 0.16);
          if (f.y < minClimbY) {
            f.y = minClimbY;
            f.vy = 2.5;
          }
          if (f.y >= groundY - 2) {
            f.surface = 'FLOOR';
            f.y = groundY;
            f.vy = 0;
          } else if (Math.random() < 0.014 && opp.surface !== f.surface) {
            // Wall jump across screen toward opponent!
            const wallDir = f.surface === 'LEFT_WALL' ? 1 : -1;
            f.surface = 'FLOOR';
            f.state = 'AIR';
            f.vx = wallDir * (6 + Math.random() * 3);
            f.vy = -5.5;
            afterimages.push({ x: f.x, y: f.y, dir: wallDir, color: f.color, life: 1 });
          }
        }

        const dx = opp.x - f.x;
        const dy = opp.y - f.y;
        const dist = Math.hypot(dx, dy);
        if (f.surface === 'FLOOR') {
          f.dir = dx >= 0 ? 1 : -1;
        } else {
          f.dir = dy >= 0 ? 1 : -1;
        }

        if (f.state === 'HIT') {
          if (f.timer === 0) f.state = 'RUN';
          continue;
        }

        // Trigger Random Superpower!
        if (f.superCooldown === 0 && f.state !== 'ATTACK' && dist > 30) {
          const sp = pickRandom(SUPERPOWERS);
          f.superType = sp;
          f.superCooldown = 190 + Math.floor(Math.random() * 200);
          f.state = 'SUPER';
          f.timer = 22;

          if (sp === 'BEAM') {
            beams.push({
              x1: f.x,
              y1: f.y - 20,
              x2: opp.x,
              y2: opp.y - 20,
              color: f.color,
              life: 1
            });
            opp.state = 'HIT';
            opp.timer = 16;
            opp.vx = (dx >= 0 ? 1 : -1) * 7;
            spawnSparks(opp.x, opp.y - 20, f.color, 10, 'ZAP!');
          } else if (sp === 'TELEPORT') {
            afterimages.push({ x: f.x, y: f.y, dir: f.dir, color: f.color, life: 1 });
            f.surface = opp.surface;
            if (f.surface === 'FLOOR') {
              f.x = Math.max(leftWallX + 10, Math.min(rightWallX - 10, opp.x + (dx >= 0 ? 22 : -22)));
              f.y = opp.y;
            } else {
              f.x = opp.x;
              f.y = Math.max(90, Math.min(groundY - 20, opp.y - 24));
            }
            opp.state = 'HIT';
            opp.timer = 14;
            spawnSparks(opp.x, opp.y - 20, '#c084fc', 9, 'FLASH!');
          } else if (sp === 'METEOR') {
            f.surface = 'FLOOR';
            f.y = Math.max(90, opp.y - 120);
            f.x = opp.x;
            f.vy = 10;
            shockwaves.push({ x: opp.x, y: Math.min(groundY, opp.y), r: 6, color: f.color, life: 1 });
            opp.state = 'HIT';
            opp.timer = 16;
            opp.vy = -5.5;
            spawnSparks(opp.x, opp.y - 10, '#f97316', 12, 'BOOM!');
          } else if (sp === 'DASH') {
            for (let k = 0; k < 3; k++) {
              afterimages.push({ x: f.x + dx * (k * 0.25), y: f.y + dy * (k * 0.25), dir: f.dir, color: f.color, life: 1 });
            }
            f.vx = (dx >= 0 ? 1 : -1) * 9;
            spawnSparks(f.x, f.y - 18, '#38bdf8', 7, 'ZIP!');
          } else if (sp === 'AURA') {
            f.auraTimer = 180;
            shockwaves.push({ x: f.x, y: f.y - 16, r: 8, color: '#fde047', life: 1 });
            popups.push({ x: f.x, y: f.y - 38, text: 'SUPER!', life: 1, color: '#fde047' });
          }
          continue;
        }

        if (f.state === 'SUPER') {
          if (f.timer === 0) f.state = 'RUN';
          continue;
        }

        if (f.state === 'ATTACK') {
          if (f.timer === 7 && dist < 38) {
            if (Math.random() < 0.22) {
              opp.vx = (dx >= 0 ? 1 : -1) * 3;
              spawnSparks((f.x + opp.x) / 2, (f.y + opp.y) / 2 - 20, '#94a3b8', 5);
            } else {
              opp.state = 'HIT';
              opp.timer = 12;
              opp.vx = (dx >= 0 ? 1 : -1) * (f.auraTimer > 0 ? 8 : 5);
              if (f.attackType === 'UPPERCUT' && opp.surface === 'FLOOR') opp.vy = -6.5;
              spawnSparks(opp.x, opp.y - 20, f.color, 7);
            }
          }
          if (f.timer === 0) f.state = 'RUN';
          continue;
        }

        // Movement & Climb AI (never stops, never dies!)
        if (f.surface === 'FLOOR') {
          if (dist > 30) {
            f.vx = (dx >= 0 ? 1 : -1) * (f.auraTimer > 0 ? 3.4 : 2.3);
            if (opp.surface !== 'FLOOR' && Math.random() < 0.04) {
              // Run toward the wall opponent is climbing!
              f.vx = (opp.surface === 'LEFT_WALL' ? -1 : 1) * 4;
            } else if (Math.random() < 0.02 && f.y === groundY) {
              f.vy = -6.8;
            }
          } else if (f.timer === 0) {
            if (Math.random() < 0.72) {
              f.state = 'ATTACK';
              f.attackType = pickRandom(['PUNCH', 'KICK', 'UPPERCUT', 'PUNCH']);
              f.timer = 13;
            } else {
              f.vx = -f.dir * 5;
              f.timer = 14;
            }
          }
        } else {
          // Climbing up/down wall toward opponent
          if (Math.abs(dy) > 28) {
            f.vy = dy >= 0 ? 2.4 : -2.4;
          } else if (dist < 38 && f.timer === 0) {
            f.state = 'ATTACK';
            f.attackType = pickRandom(['PUNCH', 'KICK']);
            f.timer = 13;
          } else {
            f.vy = (Math.random() - 0.5) * 3;
          }
        }
      }

      // Draw afterimages
      for (let i = afterimages.length - 1; i >= 0; i--) {
        const a = afterimages[i];
        a.life -= 0.07;
        if (a.life <= 0) {
          afterimages.splice(i, 1);
          continue;
        }
        drawStickman({ ...a, surface: 'FLOOR', state: 'RUN', weapon: 'fist', auraTimer: 0, phase: 0 }, tick, a.life * 0.35);
      }

      // Draw fighters
      drawStickman(fighters[0], tick);
      drawStickman(fighters[1], tick);

      // Draw energy beams
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i];
        b.life -= 0.07;
        if (b.life <= 0) {
          beams.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = b.life * 0.75;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 6 * b.life;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 * b.life;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
        ctx.restore();
      }

      // Draw shockwaves
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.r += 3.2;
        sw.life -= 0.06;
        if (sw.life <= 0) {
          shockwaves.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = sw.life * 0.65;
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.16;
        s.life -= 0.055;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = s.life * 0.8;
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x, s.y, 2.5, 2.5);
        ctx.restore();
      }

      // Popups
      for (let i = popups.length - 1; i >= 0; i--) {
        const p = popups[i];
        p.y -= 0.55;
        p.life -= 0.032;
        if (p.life <= 0) {
          popups.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = p.life * 0.78;
        ctx.fillStyle = p.color;
        ctx.font = '900 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="no-print fixed inset-0 z-30 pointer-events-none"
    />
  );
}
