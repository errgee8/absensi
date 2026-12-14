import React, { useState, useEffect, useRef } from 'react';

const GEN_Z_CORPORATE_QUOTES = [
  'Gapapa hari ini kerasa berat, suatu saat semuanya bakal indah pada waktunya 🤍',
  'Minimal hari ini kamu udah hadir dan nggak ghosting shift, that\'s already a W 🏆',
  'Burnout dikit wajar, tarik napas, minum es kopi, kita lanjut pelan-pelan ☕',
  'Capek itu valid, kamu manusia bukan robot AI. Habis shift jangan lupa istirahat ya 🌙',
  'Kerja keras hari ini bukan cuma buat target, tapi buat self-reward kamu akhir pekan nanti 🍜',
  'Vibes kerja boleh hectic, tapi mental health & senyum kamu tetap nomor satu ✨',
  'Mungkin hari ini rasanya berat banget, tapi dirimu di masa depan bakal berterima kasih karena kamu tetap melangkah 🌱',
  'Jangan terlalu keras sama diri sendiri. Kamu udah ngasih yang terbaik hari ini, dan itu sudah cukup 💛',
  'Kerja kerasmu mungkin gak selalu langsung terlihat hari ini, tapi usaha tulus gak pernah mengkhianati hasil 🌟',
  'Tarik napas pelan... masalah di floor hari ini cuma numpang lewat, bukan buat tinggal selamanya 🌤️',
  'Kalau lagi capek atau ngerasa kurang, ingat: kamu berharga bukan cuma dari kerjaanmu, tapi dari ketulusan hatimu 🫂',
  'Badai paling kencang pun selalu punya batas waktu. Bertahan sebentar lagi ya, habis gelap pasti terang 🌈',
  'Semoga rezekimu dilancarkan, service charge aman, dan setiap lelahmu dibalas kebaikan berlipat 🤍',
  'Gapapa kalau hari ini cuma bisa jalan pelan, yang penting kamu gak berhenti melangkah 🐾',
  'Stay hydrated bestie, jangan sampai dehidrasi gara-gara ngejar closingan 💧',
  'Healing boleh, tapi jangan lupa absen pulang tepat waktu biar nggak kena missing checkout ya 😉',
  'Skill boleh terus upgrade, tapi ketulusanmu melayani tamu & tim itu yang bikin kamu beda ✨',
  'Satu shift selesai = satu langkah lebih dekat ke tanggal gajian & hari libur. Semangat! 💪',
  'Kalau hari ini ada komplain atau drama kecil, anggap aja side quest buat naikin level kesabaran 🎮',
  'Nggak semua hari harus 100% produktif, kadang cukup bertahan dan selesaikan shift dengan rapi udah keren banget 👏',
  'Tim yang solid itu bukan yang nggak pernah capek, tapi yang tetap saling support pas lagi rame 🫶',
  'Senyum kamu hari ini mungkin jadi alasan tamu pulang dengan mood bagus. Keren sih kamu! 😊',
  'Pulang nanti jangan lupa makan enak ya, kamu pantas dapat hal-hal baik setelah kerja keras hari ini 🍱',
  'Focus on what you can control, sisanya serahin ke semesta dan manager kamu 😄',
  'Ingat, istirahat juga bagian dari kerja profesional. Pas break, beneran istirahat ya! 🛋️',
  'Pelan tapi pasti, semua capekmu hari ini lagi nabung hasil baik buat masa depanmu 🚀',
  'Kamu nggak sendirian kok — seluruh tim lagi berjuang bareng di shift ini. You got this! 🔥',
  'Good energy attracts good things. Terima kasih sudah bawa energi positif hari ini! 🌻'
];

const PET_POSITIONS = [
  { bottom: '16px', right: '16px', align: 'items-end' },
  { bottom: '16px', left: '16px', align: 'items-start' },
  { bottom: '96px', right: '20px', align: 'items-end' },
  { bottom: '88px', left: '20px', align: 'items-start' },
  { bottom: '150px', right: '18px', align: 'items-end' }
];

export default function PetCompanionOverlay() {
  const [quoteIdx, setQuoteIdx] = useState(null);
  const [isDodgeMsg, setIsDodgeMsg] = useState(false);
  const [dodged, setDodged] = useState(false);
  const [posIdx, setPosIdx] = useState(0);
  const [bubbleVisible, setBubbleVisible] = useState(false);
  const [bounce, setBounce] = useState(false);
  const seenRef = useRef(new Set());
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const pickNextQuote = () => {
    if (seenRef.current.size >= GEN_Z_CORPORATE_QUOTES.length) {
      seenRef.current.clear();
    }
    const available = [];
    for (let i = 0; i < GEN_Z_CORPORATE_QUOTES.length; i++) {
      if (!seenRef.current.has(i) && i !== quoteIdx) available.push(i);
    }
    const pool = available.length > 0 ? available : [0];
    const picked = pool[Math.floor(Math.random() * pool.length)];
    seenRef.current.add(picked);
    return picked;
  };

  const handlePetClick = () => {
    setBounce(true);
    setTimeout(() => setBounce(false), 380);

    if (timerRef.current) clearTimeout(timerRef.current);

    if (!dodged) {
      // 1st click: playfully dodge to another spot and say "eitsss, ga kena"
      setPosIdx((prev) => {
        const choices = PET_POSITIONS.map((_, idx) => idx).filter((idx) => idx !== prev);
        return choices[Math.floor(Math.random() * choices.length)];
      });
      setDodged(true);
      setIsDodgeMsg(true);
      setBubbleVisible(true);
      timerRef.current = setTimeout(() => {
        setBubbleVisible(false);
        setDodged(false);
      }, 6000);
      return;
    }

    // 2nd click: deliver a non-repeating quote and reset dodge state for next round
    const nextIdx = pickNextQuote();
    setQuoteIdx(nextIdx);
    setIsDodgeMsg(false);
    setDodged(false);
    setBubbleVisible(true);

    timerRef.current = setTimeout(() => {
      setBubbleVisible(false);
    }, 8000);
  };

  const curPos = PET_POSITIONS[posIdx] || PET_POSITIONS[0];
  const posStyle = {
    bottom: curPos.bottom,
    ...(curPos.left ? { left: curPos.left } : { right: curPos.right })
  };

  return (
    <div
      style={posStyle}
      className={`keep-rounded no-print fixed z-40 pointer-events-none flex flex-col ${curPos.align} gap-2 transition-all duration-300 ease-out`}
    >
      <style>{`
        @keyframes jplc-pet-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-5px); }
        }
        @keyframes jplc-pet-blink {
          0%, 92%, 100% { transform: scaleY(1); }
          96% { transform: scaleY(0.1); }
        }
        .jplc-pet-idle {
          animation: jplc-pet-float 3.2s ease-in-out infinite;
        }
        .jplc-pet-eye {
          transform-origin: center;
          animation: jplc-pet-blink 4.5s ease-in-out infinite;
        }
      `}</style>

      {/* Speech Bubble - High-Contrast Warm Light */}
      {bubbleVisible && (isDodgeMsg || quoteIdx !== null) && (
        <div
          style={{ backgroundColor: '#FFFFFF', color: '#18181B', borderColor: '#F59E0B' }}
          className="keep-rounded pointer-events-auto max-w-[260px] sm:max-w-[300px] border-2 rounded-2xl px-3.5 py-2.5 shadow-xl animate-fade-in relative"
        >
          <button
            type="button"
            onClick={() => setBubbleVisible(false)}
            style={{ color: '#71716A' }}
            className="absolute top-1.5 right-2 text-[11px] font-bold hover:opacity-75 cursor-pointer"
            aria-label="Tutup pesan"
          >
            ✕
          </button>
          {isDodgeMsg ? (
            <>
              <p style={{ color: '#18181B' }} className="text-xs sm:text-[13px] font-bold leading-snug pr-4">
                "Eitsss, ga kena! 😜"
              </p>
              <div style={{ color: '#B45309' }} className="mt-1 text-[10px] font-bold">
                🐾 Tangkap lagi buat dapet quotes penyemangat!
              </div>
            </>
          ) : (
            <>
              <p style={{ color: '#18181B' }} className="text-[11.5px] sm:text-xs font-semibold leading-relaxed pr-4">
                "{GEN_Z_CORPORATE_QUOTES[quoteIdx]}"
              </p>
              <div style={{ color: '#B45309' }} className="mt-1.5 text-[10px] font-bold">
                🐾 Tap lagi kalau mau kejar quotes lainnya
              </div>
            </>
          )}
        </div>
      )}

      {/* Interactive Cute Pet Mascot */}
      <button
        type="button"
        onClick={handlePetClick}
        title="Ketuk aku untuk kata-kata semangat 🤍"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#FCD34D' }}
        className={`keep-rounded pointer-events-auto group relative flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full border-2 shadow-lg cursor-pointer transition-transform active:scale-90 ${
          bounce ? 'scale-110' : 'jplc-pet-idle'
        }`}
      >
        <svg viewBox="0 0 64 64" className="w-9 h-9 sm:w-10 sm:h-10 drop-shadow-xs">
          {/* Ears */}
          <path d="M16 24 L13 9 L26 18 Z" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" strokeLinejoin="round" />
          <path d="M48 24 L51 9 L38 18 Z" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" strokeLinejoin="round" />
          <path d="M17 21 L15.5 13 L23 18 Z" fill="#fda4af" />
          <path d="M47 21 L48.5 13 L41 18 Z" fill="#fda4af" />

          {/* Chibi Head/Body */}
          <ellipse cx="32" cy="36" rx="20" ry="18" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" />

          {/* Rosy Cheeks */}
          <ellipse cx="20" cy="38" rx="3.5" ry="2" fill="#fda4af" opacity="0.75" />
          <ellipse cx="44" cy="38" rx="3.5" ry="2" fill="#fda4af" opacity="0.75" />

          {/* Blinking Eyes */}
          <g className="jplc-pet-eye">
            <circle cx="24" cy="33" r="2.7" fill="#1e293b" />
            <circle cx="40" cy="33" r="2.7" fill="#1e293b" />
            <circle cx="25" cy="32" r="0.9" fill="#ffffff" />
            <circle cx="41" cy="32" r="0.9" fill="#ffffff" />
          </g>

          {/* Cute Nose & Smile */}
          <polygon points="32,37 30,35 34,35" fill="#fb7185" />
          <path d="M28 39 Q32 42 36 39" fill="none" stroke="#1e293b" strokeWidth="1.8" strokeLinecap="round" />

          {/* Tiny Heart Badge */}
          <path
            d="M32 50 C32 50 27 46.8 27 44.3 C27 42.9 28.1 42 29.3 42 C30.3 42 31.3 42.7 32 43.7 C32.7 42.7 33.7 42 34.7 42 C35.9 42 37 42.9 37 44.3 C37 46.8 32 50 32 50 Z"
            fill="#fb7185"
          />
        </svg>
      </button>
    </div>
  );
}
