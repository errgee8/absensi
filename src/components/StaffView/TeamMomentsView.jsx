import React, { useState, useEffect, useRef } from 'react';
import {
  Heart,
  MessageCircle,
  Star,
  Image as ImageIcon,
  Send,
  Trash2,
  Flame,
  Sparkles,
  X,
  RefreshCw,
  Clock
} from 'lucide-react';
import {
  getTeamMoments,
  createTeamMoment,
  toggleTeamMomentLike,
  addTeamMomentComment,
  deleteTeamMoment
} from '../../utils/api';

function formatRelativeTime(iso) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  return `${days} hari lalu`;
}

function getInitials(name) {
  const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

async function compressImageForMoments(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 900;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL('image/webp', 0.72);
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/jpeg', 0.75);
        }
        resolve(out);
      };
      img.onerror = () => reject(new Error('Gagal membaca gambar'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Gagal memuat file gambar'));
    reader.readAsDataURL(file);
  });
}

function renderCaptionWithMentions(text) {
  if (!text) return null;
  const parts = String(text).split(/(@[A-Za-z0-9_]+)/g);
  return parts.map((part, idx) =>
    part.startsWith('@') ? (
      <span key={idx} className="text-blue-400 font-bold">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function TeamMomentsView({
  staff,
  onGiveStar,
  onVisitProfile
}) {
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [topMoments, setTopMoments] = useState([]);
  const [topKudos, setTopKudos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const [venueFilter, setVenueFilter] = useState('ALL');
  const [sortMode, setSortMode] = useState('latest');
  const [dailyPhotoUsed, setDailyPhotoUsed] = useState(0);
  const [dailyPhotoLimit, setDailyPhotoLimit] = useState(3);

  // Composer state
  const [caption, setCaption] = useState('');
  const [photoPreview, setPhotoPreview] = useState(null);
  const [posting, setPosting] = useState(false);
  const [composerErr, setComposerErr] = useState(null);
  const fileInputRef = useRef(null);

  // Comment & Lightbox state
  const [commentInputs, setCommentInputs] = useState({});
  const [sendingCommentId, setSendingCommentId] = useState(null);
  const [expandedComments, setExpandedComments] = useState({});
  const [lightboxUrl, setLightboxUrl] = useState(null);

  const viewerIds = [staff?.id, staff?.uuid, staff?.legacy_code].filter(Boolean).map(String);
  const remainingPhotos = Math.max(0, dailyPhotoLimit - dailyPhotoUsed);

  const loadFeed = async (reset = true) => {
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const nextOffset = reset ? 0 : posts.length;
      const res = await getTeamMoments({
        staffId: staff?.id || staff?.uuid || '',
        venue: venueFilter,
        sort: sortMode,
        offset: nextOffset,
        limit: 10
      });
      if (reset) {
        setPosts(res.posts || []);
        setStories(res.stories || []);
        setTopMoments(res.topMoments || []);
        setTopKudos(res.topKudos || []);
      } else {
        setPosts((prev) => [...prev, ...(res.posts || [])]);
      }
      setHasMore(Boolean(res.hasMore));
      setDailyPhotoUsed(Number(res.dailyPhotoUsed || 0));
      setDailyPhotoLimit(Number(res.dailyPhotoLimit || 3));
    } catch (err) {
      setComposerErr(err.message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    loadFeed(true);
  }, [venueFilter, sortMode]);

  const handlePickPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setComposerErr(null);
    if (remainingPhotos <= 0) {
      setComposerErr(`Batas upload ${dailyPhotoLimit} foto/hari sudah tercapai. Anda tetap bisa posting teks!`);
      return;
    }
    try {
      const compressed = await compressImageForMoments(file);
      setPhotoPreview(compressed);
    } catch (err) {
      setComposerErr(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (posting) return;
    if (!caption.trim() && !photoPreview) {
      setComposerErr('Tulis momen seru atau pilih foto terlebih dahulu.');
      return;
    }
    setPosting(true);
    setComposerErr(null);
    try {
      const res = await createTeamMoment({
        staffId: staff?.id || staff?.uuid,
        caption: caption.trim(),
        photoBase64: photoPreview,
        venue: staff?.venue || 'LuckyCat'
      });
      if (res?.post) {
        setPosts((prev) => [res.post, ...prev]);
        setCaption('');
        setPhotoPreview(null);
        setDailyPhotoUsed(Number(res.dailyPhotoUsed ?? dailyPhotoUsed));
      }
    } catch (err) {
      setComposerErr(err.message);
    } finally {
      setPosting(false);
    }
  };

  const handleToggleLike = async (post) => {
    const myId = String(staff?.id || staff?.uuid || '');
    const alreadyLiked = (post.likes || []).some((l) => viewerIds.includes(String(l.staffId)));
    // Optimistic UI
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== post.id) return p;
        const nextLikes = alreadyLiked
          ? (p.likes || []).filter((l) => !viewerIds.includes(String(l.staffId)))
          : [...(p.likes || []), { staffId: myId, staffName: staff?.name || 'Staff', at: new Date().toISOString() }];
        return { ...p, likes: nextLikes };
      })
    );
    try {
      await toggleTeamMomentLike(post.id, { staffId: myId, staffName: staff?.name });
    } catch {
      loadFeed(true);
    }
  };

  const handleSendComment = async (postId) => {
    const text = String(commentInputs[postId] || '').trim();
    if (!text || sendingCommentId) return;
    setSendingCommentId(postId);
    try {
      const res = await addTeamMomentComment(postId, {
        staffId: staff?.id || staff?.uuid,
        text
      });
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, comments: res.comments || [] } : p))
      );
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
      setExpandedComments((prev) => ({ ...prev, [postId]: true }));
    } catch (err) {
      setComposerErr(err.message);
    } finally {
      setSendingCommentId(null);
    }
  };

  const handleDeletePost = async (postId) => {
    try {
      await deleteTeamMoment(postId, {
        staffId: staff?.id || staff?.uuid,
        isManager: String(staff?.division || '').toLowerCase().includes('management')
      });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch (err) {
      setComposerErr(err.message);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 pb-12 pt-2">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* MAIN FEED COLUMN */}
        <div className="lg:col-span-8 space-y-4">
          {/* 1. Stories / Mood Hari Ini Strip */}
          {stories.length > 0 && (
            <div className="bg-[#101522]/85 backdrop-blur-xl border border-white/[0.08] rounded-3xl p-3.5 shadow-lg">
              <div className="flex items-center justify-between mb-2.5 px-1">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                  <span>Mood &amp; Tim Aktif</span>
                </span>
                <button
                  type="button"
                  onClick={() => loadFeed(true)}
                  className="text-[11px] font-bold text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-blue-400' : ''}`} />
                  <span>Segarkan</span>
                </button>
              </div>
              <div className="flex overflow-x-auto gap-3 pb-1 no-scrollbar">
                {stories.slice(0, 16).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onVisitProfile && onVisitProfile(st.id)}
                    className="shrink-0 flex flex-col items-center gap-1.5 group cursor-pointer w-14"
                    title={`${st.name} (${st.venue})`}
                  >
                    <div className="relative p-[2px] rounded-full bg-gradient-to-tr from-blue-500 via-indigo-400 to-amber-400 group-hover:scale-105 transition-transform">
                      <div className="w-11 h-11 rounded-full bg-[#0b0f19] p-[2px] overflow-hidden flex items-center justify-center">
                        {st.profile_photo_url ? (
                          <img
                            src={st.profile_photo_url}
                            alt={st.name}
                            loading="lazy"
                            className="w-full h-full object-cover rounded-full"
                          />
                        ) : (
                          <span className="text-xs font-black text-blue-200">{getInitials(st.name)}</span>
                        )}
                      </div>
                      {st.mood_emoji && (
                        <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#101522] border border-white/20 flex items-center justify-center text-[11px]">
                          {st.mood_emoji}
                        </span>
                      )}
                    </div>
                    <span className="text-[10.5px] font-bold text-slate-300 group-hover:text-white truncate w-full text-center">
                      {st.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. Composer Card */}
          <form
            onSubmit={handleCreatePost}
            className="bg-[#101522]/85 backdrop-blur-xl border border-white/[0.09] rounded-3xl p-4 shadow-xl space-y-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-500/20 border border-blue-400/30 overflow-hidden shrink-0 flex items-center justify-center">
                {staff?.profile_photo_url ? (
                  <img src={staff.profile_photo_url} alt={staff.name} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-xs font-black text-blue-200">{getInitials(staff?.name)}</span>
                )}
              </div>
              <textarea
                rows={2}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={`Ada momen seru apa di shift hari ini, ${staff?.name || 'Tim'}? (Bisa @mention teman)`}
                className="w-full bg-[#090d16]/80 border border-white/[0.08] focus:border-blue-400/50 rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none resize-none"
              />
            </div>

            {photoPreview && (
              <div className="relative rounded-2xl overflow-hidden border border-white/10 max-h-72 bg-black/40">
                <img src={photoPreview} alt="Preview" className="w-full max-h-72 object-contain mx-auto" />
                <button
                  type="button"
                  onClick={() => setPhotoPreview(null)}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {composerErr && (
              <div className="text-[11px] font-bold text-rose-300 bg-rose-950/50 border border-rose-500/40 rounded-xl px-3 py-2">
                {composerErr}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePickPhoto}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={remainingPhotos <= 0 || posting}
                  onClick={() => fileInputRef.current?.click()}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1.5 transition ${
                    remainingPhotos <= 0
                      ? 'bg-white/[0.02] text-slate-500 border-white/5 cursor-not-allowed'
                      : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 border-white/10 cursor-pointer'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Foto ({remainingPhotos}/{dailyPhotoLimit} hari ini)</span>
                </button>
                <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] text-slate-500">
                  <Clock className="w-3 h-3" />
                  <span>Teks unlimited • Auto-hapus 15 hari</span>
                </span>
              </div>

              <button
                type="submit"
                disabled={posting || (!caption.trim() && !photoPreview)}
                className="px-4 py-1.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-500 hover:from-blue-500 hover:to-indigo-400 disabled:opacity-40 text-white text-xs font-extrabold shadow-lg shadow-blue-600/30 transition cursor-pointer flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{posting ? 'Mengirim...' : 'Posting'}</span>
              </button>
            </div>
          </form>

          {/* 3. Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'ALL', label: 'Semua Outlet', type: 'venue' },
              { id: 'LuckyCat', label: '🐱 LuckyCat', type: 'venue' },
              { id: 'JP Karaoke', label: '🎤 JP Karaoke', type: 'venue' }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setVenueFilter(f.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                  venueFilter === f.id
                    ? 'bg-blue-600/25 text-white border-blue-400/50 shadow-sm'
                    : 'bg-white/[0.03] text-slate-400 hover:text-white border-white/[0.08]'
                }`}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSortMode((s) => (s === 'latest' ? 'popular' : 'latest'))}
              className={`ml-auto px-3.5 py-1.5 rounded-full text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                sortMode === 'popular'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/45'
                  : 'bg-white/[0.03] text-slate-400 hover:text-white border-white/[0.08]'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span>{sortMode === 'popular' ? 'Terpopuler' : 'Terbaru'}</span>
            </button>
          </div>

          {/* 4. Feed Posts */}
          {loading ? (
            <div className="bg-[#101522]/85 border border-white/[0.08] rounded-3xl p-8 text-center text-xs text-slate-400">
              Memuat Team Moments...
            </div>
          ) : posts.length === 0 ? (
            <div className="bg-[#101522]/85 border border-white/[0.08] rounded-3xl p-10 text-center space-y-2">
              <div className="text-2xl">📸</div>
              <div className="text-sm font-bold text-white">Belum ada postingan di sini</div>
              <div className="text-xs text-slate-400">Jadilah yang pertama membagikan momen seru tim hari ini!</div>
            </div>
          ) : (
            <div className="space-y-4">
              {posts.map((post) => {
                const isLiked = (post.likes || []).some((l) => viewerIds.includes(String(l.staffId)));
                const isOwner = [post.author_id, post.author_uuid, post.author_legacy_code]
                  .filter(Boolean)
                  .map(String)
                  .some((id) => viewerIds.includes(id));
                const canDelete = isOwner || String(staff?.division || '').toLowerCase().includes('management');
                const comments = post.comments || [];
                const showAllComments = Boolean(expandedComments[post.id]);
                const visibleComments = showAllComments ? comments : comments.slice(-2);

                return (
                  <article
                    key={post.id}
                    className="bg-[#101522]/85 backdrop-blur-xl border border-white/[0.08] rounded-3xl p-4 shadow-xl space-y-3"
                  >
                    {/* Author Header */}
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onVisitProfile && onVisitProfile(post.author_id)}
                        className="flex items-center gap-3 text-left cursor-pointer group"
                      >
                        <div className="w-10 h-10 rounded-full bg-blue-500/20 border border-blue-400/30 overflow-hidden shrink-0 flex items-center justify-center">
                          {post.author_photo ? (
                            <img src={post.author_photo} alt={post.author_name} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-xs font-black text-blue-200">{getInitials(post.author_name)}</span>
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-black text-white group-hover:text-blue-300 transition">
                            {post.author_name}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.2 rounded-full bg-white/[0.05] border border-white/[0.08] text-[10px] font-bold text-slate-300">
                              {post.venue === 'JP Karaoke' ? '🎤 JP' : '🐱 LuckyCat'} • {post.author_division || 'Staff'}
                            </span>
                            <span>•</span>
                            <span>{formatRelativeTime(post.created_at)}</span>
                          </div>
                        </div>
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeletePost(post.id)}
                          className="p-2 rounded-full text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                          title="Hapus postingan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Caption */}
                    {post.caption && (
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {renderCaptionWithMentions(post.caption)}
                      </p>
                    )}

                    {/* Photo */}
                    {post.photo_url && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(post.photo_url)}
                        className="w-full rounded-2xl overflow-hidden border border-white/[0.08] bg-black/30 cursor-pointer block"
                      >
                        <img
                          src={post.photo_url}
                          alt="Moment"
                          loading="lazy"
                          decoding="async"
                          className="w-full max-h-[420px] object-cover hover:scale-[1.01] transition-transform duration-300"
                        />
                      </button>
                    )}

                    {/* Reactions Row */}
                    <div className="flex items-center justify-between pt-1 border-t border-white/[0.06]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(post)}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                            isLiked
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/[0.06]'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
                          <span>{post.likes?.length || 0}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedComments((p) => ({ ...p, [post.id]: !p[post.id] }))}
                          className="px-3 py-1.5 rounded-full text-xs font-bold bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/[0.06] flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{comments.length}</span>
                        </button>

                        {onGiveStar && !isOwner && (
                          <button
                            type="button"
                            onClick={() =>
                              onGiveStar({
                                id: post.author_id,
                                uuid: post.author_uuid,
                                name: post.author_name
                              })
                            }
                            className="px-3 py-1.5 rounded-full text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-400/35 flex items-center gap-1 transition cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-300" />
                            <span>Apresiasi</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Comments Thread */}
                    {(comments.length > 0 || showAllComments) && (
                      <div className="space-y-1.5 pt-1">
                        {comments.length > 2 && !showAllComments && (
                          <button
                            type="button"
                            onClick={() => setExpandedComments((p) => ({ ...p, [post.id]: true }))}
                            className="text-[11px] font-bold text-slate-400 hover:text-blue-300 cursor-pointer"
                          >
                            Lihat semua {comments.length} komentar...
                          </button>
                        )}
                        {visibleComments.map((c) => (
                          <div key={c.id} className="text-xs bg-white/[0.03] rounded-xl px-3 py-2 border border-white/[0.05]">
                            <span className="font-black text-white mr-1.5">{c.author_name}:</span>
                            <span className="text-slate-300">{c.text}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Quick Comment Input */}
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={commentInputs[post.id] || ''}
                        onChange={(e) => setCommentInputs((p) => ({ ...p, [post.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSendComment(post.id);
                          }
                        }}
                        placeholder="Tulis komentar..."
                        className="flex-1 bg-[#090d16]/80 border border-white/[0.08] focus:border-blue-400/50 rounded-full px-3.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={sendingCommentId === post.id || !String(commentInputs[post.id] || '').trim()}
                        onClick={() => handleSendComment(post.id)}
                        className="p-2 rounded-full bg-blue-600/25 hover:bg-blue-600/45 disabled:opacity-40 text-blue-200 border border-blue-400/30 transition cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}

              {hasMore && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => loadFeed(false)}
                    className="px-5 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-bold text-slate-200 cursor-pointer"
                  >
                    {loadingMore ? 'Memuat...' : 'Muat Lebih Banyak'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* DESKTOP RIGHT SIDEBAR: Top Moments & Top Stars */}
        <aside className="hidden lg:flex flex-col lg:col-span-4 gap-4 sticky top-20">
          <div className="bg-[#101522]/85 backdrop-blur-xl border border-white/[0.08] rounded-3xl p-4 shadow-xl space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-amber-400" />
              <span>Top Momen Minggu Ini</span>
            </h3>
            {topMoments.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada momen populer.</p>
            ) : (
              <div className="space-y-2.5">
                {topMoments.map((tm) => (
                  <div key={tm.id} className="flex items-center gap-2.5 bg-white/[0.03] rounded-2xl p-2 border border-white/[0.05]">
                    {tm.photo_url ? (
                      <img src={tm.photo_url} alt="" className="w-10 h-10 rounded-xl object-cover shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-300 flex items-center justify-center text-xs font-black shrink-0">
                        💬
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">{tm.caption || tm.author_name}</div>
                      <div className="text-[10.5px] text-rose-300 font-bold">❤️ {tm.likes_count} • 💬 {tm.comments_count}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#101522]/85 backdrop-blur-xl border border-white/[0.08] rounded-3xl p-4 shadow-xl space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              <span>Bintang Apresiasi Terbanyak</span>
            </h3>
            {topKudos.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada bintang bulan ini.</p>
            ) : (
              <div className="space-y-2">
                {topKudos.map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() => onVisitProfile && onVisitProfile(tk.id)}
                    className="w-full flex items-center justify-between bg-white/[0.03] hover:bg-white/[0.06] rounded-2xl px-3 py-2 border border-white/[0.05] transition cursor-pointer"
                  >
                    <span className="text-xs font-bold text-white truncate">{tk.name}</span>
                    <span className="text-xs font-black text-amber-300 shrink-0">★ {tk.kudos_count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Lightbox Photo Preview */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[90] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 cursor-pointer"
        >
          <img src={lightboxUrl} alt="Full Moment" className="max-w-full max-h-[88vh] rounded-2xl object-contain shadow-2xl" />
        </div>
      )}
    </div>
  );
}
