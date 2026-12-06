import React, { useEffect, useRef } from 'react';

const COLORS = ['#38bdf8', '#fb7185', '#fbbf24', '#34d399', '#c084fc', '#f97316'];
const WEAPONS = ['fist', 'sword', 'staff', 'fist'];
const HIT_WORDS = ['POW!', 'BAM!', 'WHACK!', 'ZAP!', 'KO!'];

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

    const createFighter = (side, color) => {
      const margin = Math.min(120, width * 0.15);
      const x = side === 0 ? margin + Math.random() * (width * 0.22) : width - margin - Math.random() * (width * 0.22);
      return {
        x,
        y: 0,
        vx: 0,
        vy: 0,
        dir: side === 0 ? 1 : -1,
        color,
        weapon: pickRandom(WEAPONS),
        state: 'IDLE', // IDLE | RUN | ATTACK | JUMP | HIT | KO
        attackType: 'PUNCH', // PUNCH | KICK | SLASH | UPPERCUT
        timer: 0,
        hp: 100,
        phase: Math.random() * Math.PI * 2
      };
    };

    const spawnMatch = () => {
      const c1 = pickRandom(COLORS);
      const others = COLORS.filter((c) => c !== c1);
      const c2 = pickRandom(others);
      return [createFighter(0, c1), createFighter(1, c2)];
    };

    let fighters = spawnMatch();
    let roundResetTimer = 0;

    const spawnSparks = (x, y, color) => {
      for (let i = 0; i < 7; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.5 + Math.random() * 3.5;
        sparks.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.2,
          life: 1,
          color
        });
      }
      if (Math.random() < 0.45) {
        popups.push({
          x,
          y: y - 14,
          text: pickRandom(HIT_WORDS),
          life: 1,
          color
        });
      }
    };

    const drawStickman = (f, groundY, t) => {
      const x = f.x;
      const y = groundY + f.y;
      const d = f.dir;

      ctx.save();
      ctx.strokeStyle = f.color;
      ctx.fillStyle = f.color;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.globalAlpha = f.state === 'KO' ? 0.5 : 0.72;

      // Subtle shadow
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(x, groundY + 2, 10, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const lean = f.state === 'RUN' ? d * 4 : f.state === 'HIT' ? -d * 6 : f.state === 'KO' ? -d * 16 : 0;
      const bodyDrop = f.state === 'KO' ? 14 : 0;

      const hipX = x;
      const hipY = y - 14 + bodyDrop;
      const shoulderX = x + lean;
      const shoulderY = y - 27 + bodyDrop;
      const headX = shoulderX + lean * 0.4;
      const headY = shoulderY - 7;

      // Head
      ctx.beginPath();
      ctx.arc(headX, headY, 5, 0, Math.PI * 2);
      ctx.stroke();

      // Headband tail
      ctx.beginPath();
      ctx.moveTo(headX - d * 4, headY - 1);
      ctx.lineTo(headX - d * 11, headY - 3 + Math.sin(t * 0.25 + f.phase) * 2);
      ctx.stroke();

      // Torso
      ctx.beginPath();
      ctx.moveTo(shoulderX, shoulderY);
      ctx.lineTo(hipX, hipY);
      ctx.stroke();

      // Legs
      const stride = f.state === 'RUN' ? Math.sin(t * 0.35 + f.phase) * 8 : 5;
      if (f.state === 'ATTACK' && f.attackType === 'KICK') {
        // Standing leg
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX - d * 4, y);
        ctx.stroke();
        // High kick leg
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX + d * 16, hipY - 5);
        ctx.stroke();
      } else if (f.state === 'KO') {
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX + d * 12, y - 2);
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX + d * 8, y);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX + stride, y);
        ctx.moveTo(hipX, hipY);
        ctx.lineTo(hipX - stride, y);
        ctx.stroke();
      }

      // Arms + weapon
      if (f.state === 'ATTACK' && f.attackType !== 'KICK') {
        const reach = f.attackType === 'UPPERCUT' ? -10 : 0;
        const handX = shoulderX + d * 16;
        const handY = shoulderY + reach;
        ctx.beginPath();
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(handX, handY);
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(shoulderX - d * 6, shoulderY + 6);
        ctx.stroke();

        if (f.weapon === 'sword') {
          ctx.beginPath();
          ctx.strokeStyle = '#e2e8f0';
          ctx.moveTo(handX, handY);
          ctx.lineTo(handX + d * 13, handY - 6);
          ctx.stroke();
        } else if (f.weapon === 'staff') {
          ctx.beginPath();
          ctx.strokeStyle = '#fde68a';
          ctx.moveTo(handX - d * 6, handY + 6);
          ctx.lineTo(handX + d * 15, handY - 8);
          ctx.stroke();
        }
      } else {
        const swing = f.state === 'RUN' ? Math.cos(t * 0.35 + f.phase) * 6 : 3;
        ctx.beginPath();
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(shoulderX + d * 7 + swing, shoulderY + 7);
        ctx.moveTo(shoulderX, shoulderY);
        ctx.lineTo(shoulderX - d * 5 - swing, shoulderY + 8);
        ctx.stroke();
      }

      ctx.restore();
    };

    let tick = 0;
    const step = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);
      const groundY = height - 10;

      if (roundResetTimer > 0) {
        roundResetTimer -= 1;
        if (roundResetTimer === 0) {
          fighters = spawnMatch();
        }
      }

      const [f0, f1] = fighters;
      const pairs = [
        [f0, f1],
        [f1, f0]
      ];

      for (const [f, opp] of pairs) {
        f.timer = Math.max(0, f.timer - 1);
        const dx = opp.x - f.x;
        const dist = Math.abs(dx);
        if (f.state !== 'KO') {
          f.dir = dx >= 0 ? 1 : -1;
        }

        // Gravity
        if (f.y < 0 || f.vy !== 0) {
          f.y += f.vy;
          f.vy += 0.55;
          if (f.y >= 0) {
            f.y = 0;
            f.vy = 0;
          }
        }

        f.x += f.vx;
        f.vx *= 0.86;
        f.x = Math.max(24, Math.min(width - 24, f.x));

        if (f.state === 'KO') continue;

        if (f.state === 'HIT') {
          if (f.timer === 0) f.state = 'IDLE';
          continue;
        }

        if (f.state === 'ATTACK') {
          if (f.timer === 7 && dist < 34 && opp.state !== 'KO') {
            const blocked = Math.random() < 0.22;
            if (blocked) {
              opp.vx = opp.dir * -3;
              spawnSparks((f.x + opp.x) / 2, groundY - 22, '#94a3b8');
            } else {
              const dmg = 14 + Math.floor(Math.random() * 14);
              opp.hp = Math.max(0, opp.hp - dmg);
              opp.vx = f.dir * (5 + Math.random() * 3);
              if (f.attackType === 'UPPERCUT') opp.vy = -6.5;
              opp.state = opp.hp <= 0 ? 'KO' : 'HIT';
              opp.timer = opp.hp <= 0 ? 90 : 14;
              spawnSparks(opp.x, groundY - 22, f.color);
              if (opp.hp <= 0 && roundResetTimer === 0) {
                roundResetTimer = 110;
              }
            }
          }
          if (f.timer === 0) f.state = 'IDLE';
          continue;
        }

        // AI decision when IDLE or RUN
        if (opp.state === 'KO') {
          f.state = 'IDLE';
          continue;
        }

        if (dist > 28) {
          f.state = 'RUN';
          f.vx = f.dir * (1.8 + Math.random() * 1.4);
          if (Math.random() < 0.015 && f.y === 0) {
            f.vy = -6.2;
          }
        } else if (f.timer === 0) {
          if (Math.random() < 0.65) {
            f.state = 'ATTACK';
            f.attackType = pickRandom(['PUNCH', 'KICK', 'UPPERCUT', 'PUNCH']);
            f.timer = 14;
          } else {
            // Quick backstep / dodge
            f.vx = -f.dir * 4.5;
            f.timer = 16;
          }
        }
      }

      // Draw fighters
      drawStickman(f0, groundY, tick);
      drawStickman(f1, groundY, tick);

      // Update & draw sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.18;
        s.life -= 0.06;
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

      // Update & draw mini comic popups
      for (let i = popups.length - 1; i >= 0; i--) {
        const p = popups[i];
        p.y -= 0.5;
        p.life -= 0.035;
        if (p.life <= 0) {
          popups.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = p.life * 0.75;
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
