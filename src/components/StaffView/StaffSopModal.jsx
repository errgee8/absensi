import React, { useState, useMemo } from 'react';
import { formatWitaDateTime24 } from '../../utils/time';
import {
  X,
  BookOpen,
  ShieldAlert,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Sparkles,
  Scale
} from 'lucide-react';

const SOP_ACK_VERSION = 'v1';

function getSopAckKey(staffId) {
  return `jplc_sop_ack_${SOP_ACK_VERSION}_${staffId}`;
}

const UNIVERSAL_RULES = [
  {
    title: 'Penitipan HP & Kode Break',
    color: 'border-rose-200 bg-rose-50/60',
    items: [
      'Wajib menitipkan HP di Cashier sebelum shift dimulai dan setelah istirahat selesai (kecuali HOD dan Cashier).',
      'Kode break (PIN sekali pakai) hanya dapat diminta di Team Management atau Team Cashier.',
      'Dilarang menggunakan ponsel saat stand-by / on-duty. Dilarang mengambil foto/video yang melanggar privasi tamu, kerahasiaan perusahaan, SARA, atau konten sensitif.'
    ]
  },
  {
    title: 'Barang Pribadi & Area Floor',
    color: 'border-amber-200 bg-amber-50/60',
    items: [
      'Dilarang menitipkan barang pribadi di kasir.',
      'Dilarang membawa barang bawaan pribadi ke area floor (tas, helm, topi, jaket, dan lainnya).',
      'Dilarang makan atau minum di area floor saat jam kerja.',
      'Dilarang meninggalkan station yang telah ditetapkan oleh Captain.'
    ]
  },
  {
    title: 'Grooming, Uniform & Aksesoris',
    color: 'border-sky-200 bg-sky-50/60',
    items: [
      'Wajib grooming: seragam bersih, disetrika rapi, tidak robek/bau, wangi secukupnya (tidak menyengat), kuku & rambut rapi.',
      'Wajib memakai sepatu tertutup yang bersih (dilarang sandal jepit, karet rambut selain hitam, bando, dan jepit rambut mencolok).',
      'Dilarang memakai aksesoris seperti gelang, kacamata fashion, cincin aksesoris, dll. Yang diperbolehkan: jam tangan, serta anting & kalung khusus staff wanita.',
      'Dilarang memakai gantungan kunci di celana atau bagian uniform lainnya.'
    ]
  },
  {
    title: 'Sikap, Pelayanan & Komunikasi',
    color: 'border-emerald-200 bg-emerald-50/60',
    items: [
      'Wajib memiliki raut wajah yang welcome & ramah, serta menerapkan Senyum, Salam, Sapa (3S) kepada tamu, atasan, dan pemilik.',
      'Wajib mengikuti arahan atasan dengan baik dan cepat.',
      'Wajib menguasai Product Knowledge (menu, harga, varian, add-on, dan promo) serta aktif menawarkan promo/paket berjalan.',
      'Dilarang banyak mengobrol di luar kepentingan kerja/operasional.',
      'Dilarang menggunakan Walkie Talkie / HT untuk bercanda berlebih. Wajib merespon panggilan HT maksimal 1 menit, dan pesan internal penting maksimal 2 jam kerja.',
      'Dilarang keras mengobrol santai atau duduk bersama pelanggan kapan pun dan dalam situasi apa pun.',
      'Dilarang bersuara keras, berlari-larian, atau melakukan tos (high-five) / fist bump saat bertugas.'
    ]
  },
  {
    title: 'Kehadiran & Keamanan (SOP-GEN-001)',
    color: 'border-slate-200 bg-slate-50',
    items: [
      'Hadir selambat-lambatnya 30 menit sebelum jam shift dimulai untuk persiapan area kerja.',
      'Toleransi keterlambatan/pulang awal di aplikasi: 10 menit. Keterlambatan/ketidakhadiran tak terencana wajib lapor atasan minimal 60 menit sebelum shift.',
      'Pengajuan cuti tahunan / keperluan pribadi wajib minimal 14 hari kerja sebelumnya melalui aplikasi.',
      'Tukar shift tidak boleh di hari yang sama dan wajib diajukan minimal 12 jam sebelum jam shift dimulai.',
      'Dilarang menitipkan absensi atau memalsukan data kehadiran (pelanggaran berat: -50 Point).',
      'Karyawan yang sedang Day-Off (libur) dilarang keras memasuki area khusus staf (STAFF ONLY AREA/ROOM/BUILDING).',
      'Jaga kerahasiaan kata sandi, data perusahaan, dan data pelanggan. Dilarang menyambungkan USB/penyimpanan eksternal tanpa izin.'
    ]
  }
];

const DIVISION_SOPS = {
  lc_server: {
    label: 'LuckyCat — Server (Lt. 1 & Lt. 3)',
    breakRule: 'Maksimal 60 menit · Wajib PIN sekali pakai (mulai & selesai) di Management/Cashier.',
    sections: [
      {
        heading: 'Pre-Shift & Station',
        points: [
          'Cek menu Denah & Station Saya yang sudah di-ACC Management serta pengingat piket saat check-in.',
          'Dilarang meninggalkan station yang ditetapkan Captain tanpa izin/serah terima.',
          'Untuk meja SPLIT (dipegang 2 station), wajib koordinasi aktif agar order tidak dobel atau terlewat.'
        ]
      },
      {
        heading: 'Operasional & Pelayanan',
        points: [
          'Bertanggung jawab penuh atas kebersihan, kecepatan service, order, dan bill di meja/VIP/lounge area station.',
          'Lakukan double check kesiapan meja/VIP sebelum tamu masuk.',
          'Segera clear-up gelas/piring kosong dan laporkan kendala teknis atau komplain tamu ke Captain/Manager.'
        ]
      },
      {
        heading: 'Piket Toilet & Closing',
        points: [
          'Piket Toilet (1 orang / shift / lantai): Lt. 1 Shift 2, Lt. 3 Shift 1, Lt. 3 Shift 2 wajib cek & bersihkan toilet serta scan QR Checklist Restroom.',
          'Akhir shift: rapikan stik/bola, lap meja, dan serah terima status bill meja aktif ke shift berikutnya.'
        ]
      }
    ]
  },
  lc_cashier: {
    label: 'LuckyCat — Cashier',
    breakRule: 'Maksimal 60 menit · Wajib PIN sekali pakai (mulai & selesai).',
    sections: [
      {
        heading: 'Opening & Penitipan HP',
        points: [
          'Hitung & cocokkan modal awal laci, cek mesin EDC, kertas struk, dan tablet POS sebelum buka.',
          'Menerima penitipan HP staf sebelum shift & setelah break (tolak penitipan barang pribadi selain HP).'
        ]
      },
      {
        heading: 'Operasional',
        points: [
          'Catat open table, extend jam billiard, F&B, dan promo/diskon secara akurat sesuai nota.',
          'Dilarang cancel/void bill tanpa konfirmasi Manager/Supervisor.',
          'Berikan kode break hanya kepada staf yang datang langsung saat memulai/selesai istirahat.'
        ]
      },
      {
        heading: 'Closing',
        points: [
          'Cocokkan uang tunai, EDC, QRIS, dan transfer dengan laporan closing sistem.',
          'Pisahkan setoran & modal awal; laporkan selisih sekecil apa pun di hari yang sama.'
        ]
      }
    ]
  },
  lc_bar: {
    label: 'LuckyCat — Bar',
    breakRule: 'Maksimal 60 menit · Wajib PIN sekali pakai (mulai & selesai) di Management/Cashier.',
    sections: [
      {
        heading: 'Opening',
        points: [
          'Cek stok minuman, es, garnish, gelas, dan bersihkan mesin kopi/blender/chiller sebelum jam ramai.',
          'Siapkan prep bahan sesuai kebutuhan shift.'
        ]
      },
      {
        heading: 'Operasional & Closing',
        points: [
          'Buat pesanan sesuai urutan checker/tiket POS (FIFO) dengan takaran resep standar.',
          'Terapkan clean as you go dan catat setiap spoil/waste/compliment beserta alasannya.',
          'Akhir shift: cuci & keringkan peralatan, tutup bahan rapat, dan laporkan stok menipis untuk besok.'
        ]
      }
    ]
  },
  lc_kitchen: {
    label: 'LuckyCat — Kitchen',
    breakRule: 'Maksimal 60 menit sesuai jadwal shift.',
    sections: [
      {
        heading: 'Opening & Higienitas',
        points: [
          'Cek kesegaran bahan, suhu chiller/freezer, gas/kompor/fryer, dan lengkapi mise en place.',
          'Gunakan celemek/penutup kepala, cuci tangan rutin, dan pisahkan talenan mentah & matang.'
        ]
      },
      {
        heading: 'Operasional & Closing',
        points: [
          'Jaga kecepatan masak & kerapian plating standar sebelum keluar ke Server.',
          'Informasikan item sold out langsung ke Cashier & Server.',
          'Akhir shift: bersihkan kompor, exhaust, meja prep, lantai, beri label tanggal sisa bahan, dan pastikan gas/listrik aman.'
        ]
      }
    ]
  },
  lc_cs: {
    label: 'LuckyCat — Cleaning Service',
    breakRule: 'Jika jadwal SPLIT: absen 2x (10:00–15:00 & 22:00–03:00).',
    sections: [
      {
        heading: 'Kebersihan Area & Restroom Patrol',
        points: [
          'Sweeping & mopping seluruh area main, VIP, tangga/lift, dan buang sampah sebelum penuh.',
          'Cek berkala toilet Lt. 1 & Lt. 3 (sabun, tisu, bau, lantai kering) dan wajib scan QR Checklist setiap selesai pengecekan/pembersihan.',
          'Jaga kerapian gudang/alat kebersihan dan laporkan sabun/bahan habis lebih awal.'
        ]
      }
    ]
  },
  jp_server: {
    label: 'JP Karaoke — Server',
    breakRule: 'Strict No-Break Policy (JP Karaoke tidak ada jam istirahat di luar shift).',
    sections: [
      {
        heading: 'Pre-Shift & Room Readiness',
        points: [
          'Lakukan double check kondisi room (meja, sofa, remote, mic cover, tisu, AC, lampu) sebelum tamu masuk.',
          'Antar tamu dengan 3S (Senyum, Salam, Sapa) dan tawarkan promo/paket berjalan secara aktif.'
        ]
      },
      {
        heading: 'Operasional, Piket Bar & Closing',
        points: [
          'Responsif pada panggilan room dan segera clear-up gelas/piring kosong.',
          'Bagi yang mendapat Piket Bar di roster, wajib membantu kebersihan & kesiapan area bar.',
          'Reset room segera setelah tamu check-out (bersih, wangi, mic/gelas steril, laporkan lost & found).'
        ]
      }
    ]
  },
  jp_cashier: {
    label: 'JP Karaoke — Cashier',
    breakRule: 'Strict No-Break Policy (koordinasi rekan bila perlu ke toilet, jangan tinggalkan kasir kosong).',
    sections: [
      {
        heading: 'Operasional & Closing',
        points: [
          'Verifikasi modal awal, koneksi billing karaoke, EDC, QRIS, dan daftar reservasi sebelum buka.',
          'Terima penitipan HP staf sebelum shift (tolak penitipan barang pribadi selain HP).',
          'Input jam mulai/extend/move room akurat; cek promo/voucher sebelum tutup bill.',
          'Closing: rekonsiliasi tunai, EDC, dan QRIS dengan billing sistem; laporkan selisih segera.'
        ]
      }
    ]
  },
  jp_storage: {
    label: 'JP Karaoke — Storage Staff',
    breakRule: 'Strict No-Break Policy (JP Karaoke tidak ada jam istirahat di luar shift).',
    sections: [
      {
        heading: 'Pengelolaan Gudang & Stok',
        points: [
          'Hitung & cek fisik penerimaan barang supplier sesuai surat jalan.',
          'Terapkan sistem FIFO (First In, First Out) dan catat setiap barang masuk/keluar dengan jelas.',
          'Jaga keamanan gudang — batasi akses masuk tanpa pencatatan.',
          'Lakukan stok opname cepat item fast-moving sebelum tutup dan kirim daftar restock.'
        ]
      }
    ]
  },
  jp_sound: {
    label: 'JP Karaoke — Sound / Operator',
    breakRule: 'Strict No-Break Policy (JP Karaoke tidak ada jam istirahat di luar shift).',
    sections: [
      {
        heading: 'Operasional Teknis Room',
        points: [
          'Tes seluruh audio, server lagu, layar TV, mic wireless (baterai penuh), AC, dan lampu tiap room sebelum buka.',
          'Siaga merespons keluhan teknis secepat mungkin dan catat kerusakan yang tidak bisa langsung diperbaiki.',
          'Dilarang mengubah setting master audio/mixer tanpa izin Management.',
          'Closing: matikan seluruh perangkat audio/TV/AC/lampu, isi ulang baterai mic, rapikan ruang operator.'
        ]
      }
    ]
  }
};

function detectDefaultSopKey(staff) {
  const isJP = String(staff?.venue || '').toLowerCase().includes('jp');
  const div = String(staff?.division || '').toLowerCase();
  if (isJP) {
    if (div.includes('cashier') || div.includes('kasir')) return 'jp_cashier';
    if (div.includes('storage') || div.includes('gudang')) return 'jp_storage';
    if (div.includes('sound') || div.includes('operator')) return 'jp_sound';
    return 'jp_server';
  }
  if (div.includes('cashier') || div.includes('kasir')) return 'lc_cashier';
  if (div.includes('bar')) return 'lc_bar';
  if (div.includes('kitchen') || div.includes('dapur')) return 'lc_kitchen';
  if (div.includes('clean')) return 'lc_cs';
  return 'lc_server';
}

export default function StaffSopModal({ isOpen, onClose, staff }) {
  const defaultKey = useMemo(() => detectDefaultSopKey(staff), [staff]);
  const [tab, setTab] = useState('DIVISION');
  const [ackAt, setAckAt] = useState(() => {
    try {
      return staff?.id ? localStorage.getItem(getSopAckKey(staff.id)) : null;
    } catch {
      return null;
    }
  });

  if (!isOpen || !staff) return null;

  const sopData = DIVISION_SOPS[defaultKey];

  const handleAcknowledge = () => {
    const nowText = formatWitaDateTime24(new Date().toISOString());
    try {
      localStorage.setItem(getSopAckKey(staff.id), nowText);
    } catch {}
    setAckAt(nowText);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#FAF9F6] rounded-t-3xl sm:rounded-3xl w-full max-w-2xl h-[92vh] sm:h-auto sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-[#E7E5DE]">
        <div className="px-4 sm:px-5 py-3 bg-white border-b border-[#E7E5DE] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#18181B] text-amber-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-[#18181B] truncate">SOP &amp; Rules</h3>
              <p className="text-[10.5px] text-[#71716A] truncate">SOP-GEN-001 · {staff.venue} · {staff.division}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-[#EFECE4] text-[#52524B] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3.5 sm:px-5 py-2 bg-white border-b border-[#F0EFE9] flex items-center gap-1.5 overflow-x-auto flex-nowrap shrink-0" style={{ WebkitOverflowScrolling: 'touch' }}>
          {[
            { key: 'DIVISION', label: 'SOP Divisi Saya', icon: ClipboardCheck },
            { key: 'RULES', label: 'Tata Tertib Umum', icon: ShieldAlert },
            { key: 'SANCTIONS', label: 'Sanksi & Poin', icon: Scale }
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition ${
                  tab === t.key ? 'bg-[#18181B] text-amber-400' : 'bg-[#F4F3EE] text-[#52524B] hover:bg-[#E7E5DE]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3" style={{ WebkitOverflowScrolling: 'touch' }}>
          {tab === 'DIVISION' && (
            <>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#18181B] text-amber-400 text-xs font-black">
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>{sopData.label}</span>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs flex items-start gap-2">
                <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-black text-amber-950">Aturan Break: </span>
                  <span className="text-amber-900 font-semibold">{sopData.breakRule}</span>
                </div>
              </div>

              {sopData.sections.map((sec) => (
                <div key={sec.heading} className="bg-white border border-[#E7E5DE] rounded-2xl p-4 space-y-2">
                  <div className="text-xs font-black text-[#18181B] uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>{sec.heading}</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#3D434D] list-disc pl-4 leading-relaxed">
                    {sec.points.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </>
          )}

          {tab === 'RULES' && UNIVERSAL_RULES.map((grp) => (
            <div key={grp.title} className={`rounded-2xl border p-4 space-y-2 ${grp.color}`}>
              <div className="text-xs font-black text-[#18181B] uppercase tracking-wider">{grp.title}</div>
              <ul className="space-y-1.5 text-xs text-[#18181B] list-disc pl-4 leading-relaxed">
                {grp.items.map((it, i) => (
                  <li key={i}>{it}</li>
                ))}
              </ul>
            </div>
          ))}

          {tab === 'SANCTIONS' && (
            <div className="space-y-3 text-xs">
              <div className="bg-white border border-amber-200 rounded-2xl p-4 space-y-1">
                <div className="font-black text-amber-900">1. Pelanggaran Pertama</div>
                <p className="text-[#3D434D] leading-relaxed">
                  Teguran lisan dan sesi pembinaan oleh atasan langsung beserta pengurangan Point sesuai ketentuan Management.
                </p>
              </div>
              <div className="bg-white border border-orange-200 rounded-2xl p-4 space-y-1">
                <div className="font-black text-orange-900">2. Pelanggaran Kedua</div>
                <p className="text-[#3D434D] leading-relaxed">
                  Surat Peringatan Tertulis (SP) yang dicatat resmi dalam berkas kepegawaian.
                </p>
              </div>
              <div className="bg-white border border-rose-300 rounded-2xl p-4 space-y-1">
                <div className="font-black text-rose-900">3. Pelanggaran Berat / Berulang</div>
                <p className="text-[#3D434D] leading-relaxed">
                  Surat Peringatan Keras, skorsing, hingga Pemutusan Hubungan Kerja (PHK). Pencurian, kekerasan fisik, penipuan, atau pembocoran rahasia perusahaan dapat langsung dikenakan PHK sepihak.
                </p>
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 font-bold text-rose-900">
                Menitipkan absensi atau memalsukan data kehadiran = Pelanggaran Berat (-50 Point).
              </div>

              <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 space-y-2.5">
                <div className="font-black text-[#18181B] text-xs uppercase tracking-wider">Aturan Denda Telat (Potongan Service Charge)</div>
                <ul className="space-y-1 text-[#3D434D] list-disc pl-4 leading-relaxed">
                  <li><strong>Toleransi (Grace Period):</strong> 10 menit pertama tidak dianggap telat.</li>
                  <li><strong>Interval Kelipatan:</strong> setiap kelipatan <strong>10 menit</strong> keterlambatan (tanpa ACC Manager) dikenakan potongan <strong>Rp 50.000</strong>.</li>
                  <li><strong>Berhak SC:</strong> masa kerja strictly lebih dari <strong>3 bulan</strong>.</li>
                </ul>
                <div className="rounded-xl bg-[#FAF9F6] border border-[#E7E5DE] p-3 text-[11px] space-y-1 text-[#18181B]">
                  <div className="font-black">Contoh Perhitungan Denda Telat:</div>
                  <div>• Telat <strong>8 menit</strong> → Rp 0 (masih dalam toleransi 10 menit)</div>
                  <div>• Telat <strong>15 menit</strong> → melewati 10 menit pertama (1× kelipatan) = <strong>Rp 50.000</strong></div>
                  <div>• Telat <strong>25 menit</strong> → 2× kelipatan = <strong>Rp 100.000</strong></div>
                  <div>• Jika sudah <strong>di-ACC penuh</strong> oleh Management → tidak dikenakan denda</div>
                </div>
              </div>

              <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 space-y-2.5">
                <div className="font-black text-[#18181B] text-xs uppercase tracking-wider">Aturan Perhitungan Poin (Minus &amp; Plus)</div>
                <ul className="space-y-1 text-[#3D434D] list-disc pl-4 leading-relaxed">
                  <li><strong>Total poin = 0:</strong> tidak ada perhitungan (Rp 0).</li>
                  <li><strong>Poin Minus (−1):</strong> potongan <strong>Rp 5.000 / poin minus</strong>.</li>
                  <li><strong>Poin Plus (+1):</strong> bonus <strong>Rp 10.000 / poin plus</strong>.</li>
                  <li><strong>Poin Plus (+) hanya bisa didapatkan dari:</strong> Laporan Integritas yang valid, Pemberian Ide yang disetujui/dijalankan, dan/atau pemberian manual dari Management berdasarkan penilaian objektif di lapangan.</li>
                </ul>
                <div className="rounded-xl bg-[#FAF9F6] border border-[#E7E5DE] p-3 text-[11px] space-y-1 text-[#18181B]">
                  <div className="font-black">Contoh Perhitungan Poin:</div>
                  <div>• Total poin <strong>0</strong> → Tidak ada potongan / bonus (<strong>Rp 0</strong>)</div>
                  <div>• Total poin <strong>+3</strong> → 3 × Rp 10.000 = <strong>Bonus +Rp 30.000</strong></div>
                  <div>• Total poin <strong>−10</strong> → 10 × Rp 5.000 = <strong>Potongan −Rp 50.000</strong></div>
                  <div>• Titip absen (<strong>−50 poin</strong>) → 50 × Rp 5.000 = <strong>Potongan −Rp 250.000</strong> (+ evaluasi berat/SP)</div>
                </div>
              </div>
              <div className="text-[10.5px] text-[#71716A] italic">
                *Nominal default mengacu pada Master Settings aktif dan dapat disesuaikan oleh Management.
              </div>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 bg-white border-t border-[#E7E5DE] flex flex-wrap items-center justify-between gap-2 shrink-0">
          {ackAt ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              <span>Sudah dibaca ({ackAt})</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleAcknowledge}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Saya Sudah Membaca &amp; Memahami</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#F4F3EE] hover:bg-[#E7E5DE] text-[#18181B] text-xs font-bold cursor-pointer ml-auto"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
