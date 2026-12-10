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
  Clock,
  Plus,
  Eye,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import {
  getTeamMoments,
  createTeamMoment,
  toggleTeamMomentLike,
  addTeamMomentComment,
  deleteTeamMoment,
  createTeamStory,
  markTeamStoryViewed,
  toggleTeamStoryLike,
  replyTeamStory,
  deleteTeamStory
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
  const [storyGroups, setStoryGroups] = useState([]);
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
  const [mentionQuery, setMentionQuery] = useState(null); // string after '@' when active
  const [photoPreview, setPhotoPreview] = useState(null);
  const [posting, setPosting] = useState(false);
  const [composerErr, setComposerErr] = useState(null);
  const fileInputRef = useRef(null);

  // Comment & Lightbox state
  const [commentInputs, setCommentInputs] = useState({});
  const [sendingCommentId, setSendingCommentId] = useState(null);
  const [expandedComments, setExpandedComments] = useState({});
  const [lightboxUrl, setLightboxUrl] = useState(null);

  // 24h Stories Upload & Viewer state
  const [storyUploadOpen, setStoryUploadOpen] = useState(false);
  const [storyPhotoPreview, setStoryPhotoPreview] = useState(null);
  const [storyCaption, setStoryCaption] = useState('');
  const [uploadingStory, setUploadingStory] = useState(false);
  const [storyUploadErr, setStoryUploadErr] = useState(null);
  const storyFileRef = useRef(null);

  const [activeStoryGroupIdx, setActiveStoryGroupIdx] = useState(null);
  const [activeStoryItemIdx, setActiveStoryItemIdx] = useState(0);
  const [likesModalPost, setLikesModalPost] = useState(null);
  const [storyReplyText, setStoryReplyText] = useState('');
  const [sendingStoryReply, setSendingStoryReply] = useState(false);
  const [showStoryReplies, setShowStoryReplies] = useState(false);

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
        setStoryGroups(res.storyGroups || []);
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

  const handleToggleStoryLike = async (story) => {
    if (!story?.id) return;
    try {
      const res = await toggleTeamStoryLike(story.id, {
        staffId: staff?.id || staff?.uuid,
        staffName: staff?.name
      });
      setStoryGroups((prev) =>
        prev.map((grp) => ({
          ...grp,
          items: (grp.items || []).map((it) =>
            it.id === story.id ? { ...it, likes: res.likes || [] } : it
          )
        }))
      );
    } catch {}
  };

  const handleSendStoryReply = async (story) => {
    const clean = String(storyReplyText || '').trim();
    if (!story?.id || !clean || sendingStoryReply) return;
    setSendingStoryReply(true);
    try {
      const res = await replyTeamStory(story.id, {
        staffId: staff?.id || staff?.uuid,
        text: clean
      });
      setStoryGroups((prev) =>
        prev.map((grp) => ({
          ...grp,
          items: (grp.items || []).map((it) =>
            it.id === story.id ? { ...it, replies: res.replies || [] } : it
          )
        }))
      );
      setStoryReplyText('');
      setShowStoryReplies(true);
    } catch {} finally {
      setSendingStoryReply(false);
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

  const handlePickStoryPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStoryUploadErr(null);
    if (remainingPhotos <= 0) {
      setStoryUploadErr(`Batas upload ${dailyPhotoLimit} foto/hari sudah tercapai.`);
      return;
    }
    try {
      const compressed = await compressImageForMoments(file);
      setStoryPhotoPreview(compressed);
    } catch (err) {
      setStoryUploadErr(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadStory = async (e) => {
    e.preventDefault();
    if (uploadingStory || !storyPhotoPreview) return;
    setUploadingStory(true);
    setStoryUploadErr(null);
    try {
      const res = await createTeamStory({
        staffId: staff?.id || staff?.uuid,
        photoBase64: storyPhotoPreview,
        caption: storyCaption.trim()
      });
      setDailyPhotoUsed(Number(res.dailyPhotoUsed ?? dailyPhotoUsed + 1));
      setStoryPhotoPreview(null);
      setStoryCaption('');
      setStoryUploadOpen(false);
      await loadFeed(true);
    } catch (err) {
      setStoryUploadErr(err.message);
    } finally {
      setUploadingStory(false);
    }
  };

  const currentStoryGroup = activeStoryGroupIdx !== null ? storyGroups[activeStoryGroupIdx] : null;
  const currentStoryItem = currentStoryGroup ? currentStoryGroup.items?.[activeStoryItemIdx] : null;

  useEffect(() => {
    if (!currentStoryItem) return;
    const myId = String(staff?.id || staff?.uuid || '');
    markTeamStoryViewed(currentStoryItem.id, { staffId: myId, staffName: staff?.name }).catch(() => {});

    const timer = setTimeout(() => {
      if (activeStoryItemIdx + 1 < (currentStoryGroup?.items?.length || 0)) {
        setActiveStoryItemIdx((i) => i + 1);
      } else if (activeStoryGroupIdx + 1 < storyGroups.length) {
        setActiveStoryGroupIdx((g) => g + 1);
        setActiveStoryItemIdx(0);
      } else {
        setActiveStoryGroupIdx(null);
        setActiveStoryItemIdx(0);
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [activeStoryGroupIdx, activeStoryItemIdx, currentStoryItem?.id]);

  const handleDeleteStoryItem = async (storyId) => {
    try {
      await deleteTeamStory(storyId, {
        staffId: staff?.id || staff?.uuid,
        isManager: String(staff?.division || '').toLowerCase().includes('management')
      });
      setActiveStoryGroupIdx(null);
      setActiveStoryItemIdx(0);
      await loadFeed(true);
    } catch {}
  };

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 pb-12 pt-2">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* MAIN FEED COLUMN */}
        <div className="lg:col-span-8 space-y-4">
          {/* 1. Stories (24h) & Mood Hari Ini Strip */}
          <div className="bg-[#101522]/85 backdrop-blur-xl border border-white/[0.08] rounded-3xl p-3.5 shadow-lg">
            <div className="flex items-center justify-between mb-2.5 px-1">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                <span>Story 24 Jam &amp; Mood Tim</span>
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
              {/* + Upload Story Kamu */}
              <button
                type="button"
                onClick={() => {
                  setStoryUploadErr(null);
                  setStoryPhotoPreview(null);
                  setStoryCaption('');
                  setStoryUploadOpen(true);
                }}
                className="shrink-0 flex flex-col items-center gap-1.5 group cursor-pointer w-14"
                title="Buat Story 24 Jam"
              >
                <div className="relative p-[2px] rounded-full border-2 border-dashed border-blue-400/60 group-hover:border-blue-400 group-hover:scale-105 transition-transform">
                  <div className="w-11 h-11 rounded-full bg-[#0b0f19] overflow-hidden flex items-center justify-center">
                    {staff?.profile_photo_url ? (
                      <img src={staff.profile_photo_url} alt={staff.name} className="w-full h-full object-cover opacity-80" />
                    ) : (
                      <span className="text-xs font-black text-blue-200">{getInitials(staff?.name)}</span>
                    )}
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-blue-500 text-white border-2 border-[#101522] flex items-center justify-center shadow">
                    <Plus className="w-3 h-3 stroke-[3]" />
                  </span>
                </div>
                <span className="text-[10.5px] font-bold text-blue-300 truncate w-full text-center">
                  Story +
                </span>
              </button>

              {/* Active 24-hour Story Bubbles */}
              {storyGroups.map((grp, gIdx) => (
                <button
                  key={`sg-${grp.author_uuid || grp.author_id}`}
                  type="button"
                  onClick={() => {
                    setActiveStoryGroupIdx(gIdx);
                    setActiveStoryItemIdx(0);
                  }}
                  className="shrink-0 flex flex-col items-center gap-1.5 group cursor-pointer w-14"
                  title={`Lihat Story ${grp.author_name} (${grp.items?.length || 1})`}
                >
                  <div
                    className={`relative p-[2.5px] rounded-full group-hover:scale-105 transition-transform ${
                      grp.hasUnseen
                        ? 'bg-gradient-to-tr from-amber-400 via-rose-500 to-blue-500 shadow-[0_0_12px_rgba(244,63,94,0.45)]'
                        : 'bg-slate-600'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-full bg-[#0b0f19] p-[2px] overflow-hidden flex items-center justify-center">
                      {grp.author_photo ? (
                        <img src={grp.author_photo} alt={grp.author_name} className="w-full h-full object-cover rounded-full" />
                      ) : (
                        <span className="text-xs font-black text-blue-200">{getInitials(grp.author_name)}</span>
                      )}
                    </div>
                  </div>
                  <span className="text-[10.5px] font-bold text-white truncate w-full text-center">
                    {grp.author_name}
                  </span>
                </button>
              ))}

              {/* Colleague Mood / Profile Bubbles */}
              {stories
                .filter((st) => !storyGroups.some((g) => String(g.author_id) === String(st.id) || String(g.author_uuid) === String(st.uuid)))
                .slice(0, 14)
                .map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onVisitProfile && onVisitProfile(st.id)}
                    className="shrink-0 flex flex-col items-center gap-1.5 group cursor-pointer w-14"
                    title={`Lihat profil ${st.name} (${st.venue})`}
                  >
                    <div className="relative p-[2px] rounded-full bg-white/15 group-hover:bg-blue-400/50 group-hover:scale-105 transition-transform">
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
                    <span className="text-[10.5px] font-bold text-slate-400 group-hover:text-white truncate w-full text-center">
                      {st.name}
                    </span>
                  </button>
                ))}
            </div>
          </div>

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
              <div className="relative flex-1">
                <textarea
                  rows={2}
                  value={caption}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCaption(val);
                    const match = val.slice(0, e.target.selectionStart || val.length).match(/@([a-zA-Z0-9_ ]{0,20})$/);
                    setMentionQuery(match ? match[1].toLowerCase() : null);
                  }}
                  placeholder={`Ada momen seru apa di shift hari ini, ${staff?.name || 'Tim'}? (Ketik @nama untuk tag)`}
                  className="w-full bg-[#090d16]/80 border border-white/[0.08] focus:border-blue-400/50 rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none resize-none"
                />

                {mentionQuery !== null && (() => {
                  const matches = stories
                    .filter((st) => st.name && st.name.toLowerCase().includes(mentionQuery))
                    .slice(0, 6);
                  if (matches.length === 0) return null;
                  return (
                    <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-[#0d1220]/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-1.5 space-y-0.5 max-h-52 overflow-y-auto">
                      <div className="px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400">
                        Tag Rekan / Manager
                      </div>
                      {matches.map((st) => (
                        <button
                          key={`m-${st.id}`}
                          type="button"
                          onClick={() => {
                            const updated = caption.replace(/@([a-zA-Z0-9_ ]{0,20})$/, `@${st.name} `);
                            setCaption(updated);
                            setMentionQuery(null);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl hover:bg-blue-600/25 text-left transition cursor-pointer"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-blue-500/20 border border-blue-400/30 overflow-hidden flex items-center justify-center shrink-0">
                              {st.profile_photo_url ? (
                                <img src={st.profile_photo_url} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-[9px] font-black text-blue-200">{getInitials(st.name)}</span>
                              )}
                            </span>
                            <span className="text-xs font-bold text-white truncate">{st.name}</span>
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                            {st.venue === 'JP Karaoke' ? 'JP' : 'LC'} • {st.division}
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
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
              Memuat Portalgram...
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

                    {/* Likes Summary (Clickable to see all likers) */}
                    {Array.isArray(post.likes) && post.likes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setLikesModalPost(post)}
                        className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer text-left"
                      >
                        <div className="flex -space-x-1.5">
                          {post.likes.slice(0, 3).map((lk) => (
                            <div
                              key={lk.staffId}
                              className="w-4 h-4 rounded-full bg-rose-500/30 border border-[#0e131e] overflow-hidden flex items-center justify-center text-[7px] font-black text-rose-200"
                            >
                              {lk.staffPhoto ? (
                                <img src={lk.staffPhoto} alt="" className="w-full h-full object-cover" />
                              ) : (
                                getInitials(lk.staffName)
                              )}
                            </div>
                          ))}
                        </div>
                        <span>
                          Disukai oleh <strong className="text-white">{post.likes[post.likes.length - 1]?.staffName || 'Rekan'}</strong>
                          {post.likes.length > 1 && ` dan ${post.likes.length - 1} lainnya`}
                        </span>
                      </button>
                    )}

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
                          <div key={c.id} className="text-xs bg-white/[0.03] rounded-xl px-2.5 py-2 border border-white/[0.05] flex items-start gap-2">
                            <button
                              type="button"
                              onClick={() => onVisitProfile && onVisitProfile(c.staffId)}
                              className="w-6 h-6 rounded-full bg-blue-500/20 border border-blue-400/30 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer mt-0.5"
                            >
                              {c.author_photo ? (
                                <img src={c.author_photo} alt={c.author_name} className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-[9px] font-black text-blue-200">{getInitials(c.author_name)}</span>
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => onVisitProfile && onVisitProfile(c.staffId)}
                                className="font-black text-white hover:text-blue-300 mr-1.5 cursor-pointer"
                              >
                                {c.author_name}:
                              </button>
                              <span className="text-slate-300 break-words">{c.text}</span>
                            </div>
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

      {/* Upload Story (24h) Modal */}
      {storyUploadOpen && (
        <div className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form
            onSubmit={handleUploadStory}
            className="w-full max-w-sm bg-[#101522] border border-white/15 rounded-3xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-white">Buat Story (24 Jam)</h3>
                <p className="text-[11px] text-slate-400">
                  Sisa kuota foto hari ini: {remainingPhotos}/{dailyPhotoLimit} (Feed &amp; Story)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStoryUploadOpen(false)}
                className="p-1.5 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              ref={storyFileRef}
              type="file"
              accept="image/*"
              onChange={handlePickStoryPhoto}
              className="hidden"
            />

            {storyPhotoPreview ? (
              <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-black/40 max-h-72">
                <img src={storyPhotoPreview} alt="Story preview" className="w-full max-h-72 object-contain mx-auto" />
                <button
                  type="button"
                  onClick={() => setStoryPhotoPreview(null)}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={remainingPhotos <= 0}
                onClick={() => storyFileRef.current?.click()}
                className="w-full py-10 rounded-2xl border-2 border-dashed border-blue-400/40 hover:border-blue-400 bg-blue-500/5 flex flex-col items-center justify-center gap-2 text-xs font-bold text-blue-300 cursor-pointer transition"
              >
                <ImageIcon className="w-7 h-7 text-blue-400" />
                <span>{remainingPhotos > 0 ? 'Pilih Foto Story' : 'Kuota 3 Foto Hari Ini Habis'}</span>
              </button>
            )}

            <input
              type="text"
              maxLength={180}
              value={storyCaption}
              onChange={(e) => setStoryCaption(e.target.value)}
              placeholder="Tulis teks singkat (opsional)..."
              className="w-full bg-[#090d16] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-400/50"
            />

            {storyUploadErr && (
              <div className="text-[11px] font-bold text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-xl px-3 py-2">
                {storyUploadErr}
              </div>
            )}

            <button
              type="submit"
              disabled={uploadingStory || !storyPhotoPreview}
              className="w-full py-2.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-500 hover:from-blue-500 hover:to-indigo-400 disabled:opacity-40 text-white text-xs font-extrabold shadow-lg cursor-pointer"
            >
              {uploadingStory ? 'Mengunggah Story...' : 'Bagikan ke Story (24 Jam)'}
            </button>
          </form>
        </div>
      )}

      {/* Full-Screen 24h Story Viewer */}
      {currentStoryGroup && currentStoryItem && (
        <div className="fixed inset-0 z-[95] bg-black/95 backdrop-blur-lg flex items-center justify-center p-2 sm:p-4">
          <div className="relative w-full max-w-md h-[86vh] max-h-[760px] bg-[#090d16] border border-white/15 rounded-3xl overflow-hidden flex flex-col shadow-2xl">
            {/* Progress Bars */}
            <div className="absolute top-3 inset-x-3 z-20 flex gap-1">
              {(currentStoryGroup.items || []).map((it, idx) => (
                <div key={it.id} className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className={`h-full bg-white transition-all ${
                      idx < activeStoryItemIdx ? 'w-full' : idx === activeStoryItemIdx ? 'w-full opacity-90' : 'w-0'
                    }`}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
            <div className="relative z-20 pt-6 px-4 pb-3 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent">
              <button
                type="button"
                onClick={() => {
                  setActiveStoryGroupIdx(null);
                  if (onVisitProfile) onVisitProfile(currentStoryGroup.author_id);
                }}
                className="flex items-center gap-2.5 text-left cursor-pointer"
              >
                <div className="w-9 h-9 rounded-full bg-blue-500/20 border border-white/30 overflow-hidden flex items-center justify-center">
                  {currentStoryGroup.author_photo ? (
                    <img src={currentStoryGroup.author_photo} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xs font-black text-white">{getInitials(currentStoryGroup.author_name)}</span>
                  )}
                </div>
                <div>
                  <div className="text-xs font-black text-white">{currentStoryGroup.author_name}</div>
                  <div className="text-[10px] text-slate-300">
                    {currentStoryGroup.author_venue} • {formatRelativeTime(currentStoryItem.created_at)}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1.5">
                {([currentStoryItem.author_id, currentStoryItem.author_uuid, currentStoryItem.author_legacy_code]
                  .filter(Boolean)
                  .map(String)
                  .some((id) => viewerIds.includes(id)) ||
                  String(staff?.division || '').toLowerCase().includes('management')) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteStoryItem(currentStoryItem.id)}
                    className="p-2 rounded-full bg-black/50 hover:bg-rose-600 text-white cursor-pointer"
                    title="Hapus Story"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStoryGroupIdx(null)}
                  className="p-2 rounded-full bg-black/50 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Story Image + Tap Left/Right Navigation */}
            <div className="relative flex-1 flex items-center justify-center bg-black overflow-hidden">
              <img
                src={currentStoryItem.photo_url}
                alt="Story"
                className="w-full h-full object-contain"
              />
              <button
                type="button"
                aria-label="Sebelumnya"
                onClick={() => {
                  if (activeStoryItemIdx > 0) setActiveStoryItemIdx((i) => i - 1);
                  else if (activeStoryGroupIdx > 0) {
                    setActiveStoryGroupIdx((g) => g - 1);
                    setActiveStoryItemIdx(0);
                  }
                }}
                className="absolute inset-y-0 left-0 w-1/3 cursor-pointer flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition"
              >
                <span className="p-1.5 rounded-full bg-black/50 text-white"><ChevronLeft className="w-5 h-5" /></span>
              </button>
              <button
                type="button"
                aria-label="Berikutnya"
                onClick={() => {
                  if (activeStoryItemIdx + 1 < (currentStoryGroup?.items?.length || 0)) {
                    setActiveStoryItemIdx((i) => i + 1);
                  } else if (activeStoryGroupIdx + 1 < storyGroups.length) {
                    setActiveStoryGroupIdx((g) => g + 1);
                    setActiveStoryItemIdx(0);
                  } else {
                    setActiveStoryGroupIdx(null);
                  }
                }}
                className="absolute inset-y-0 right-0 w-2/3 cursor-pointer flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition"
              >
                <span className="p-1.5 rounded-full bg-black/50 text-white"><ChevronRight className="w-5 h-5" /></span>
              </button>
            </div>

            {/* Bottom Caption + Views + Likes + Replies + Reply Input */}
            <div className="relative z-20 p-4 bg-gradient-to-t from-black via-black/90 to-transparent space-y-2.5">
              {currentStoryItem.caption && (
                <p className="text-xs sm:text-sm text-white font-medium text-center">{currentStoryItem.caption}</p>
              )}

              {/* Replies Drawer */}
              {showStoryReplies && (
                <div className="max-h-36 overflow-y-auto bg-[#0e131e]/95 border border-white/10 rounded-2xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[10.5px] font-black text-slate-300 px-1">
                    <span>Balasan &amp; Suka Story ({(currentStoryItem.replies || []).length})</span>
                    <button
                      type="button"
                      onClick={() => setShowStoryReplies(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                  {(currentStoryItem.likes || []).length > 0 && (
                    <div className="text-[10.5px] text-rose-300 px-1 flex items-center gap-1 flex-wrap">
                      <Heart className="w-3 h-3 fill-rose-400 text-rose-400" />
                      <span>Disukai: {(currentStoryItem.likes || []).map((l) => l.staffName).join(', ')}</span>
                    </div>
                  )}
                  {(currentStoryItem.replies || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500 text-center py-2">Belum ada balasan story.</p>
                  ) : (
                    (currentStoryItem.replies || []).map((rep) => (
                      <div key={rep.id} className="flex items-start gap-2 text-xs bg-white/[0.04] rounded-xl px-2.5 py-1.5">
                        <div className="w-5 h-5 rounded-full bg-blue-500/20 overflow-hidden shrink-0 flex items-center justify-center mt-0.5">
                          {rep.author_photo ? (
                            <img src={rep.author_photo} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[8px] font-black text-blue-200">{getInitials(rep.author_name)}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="font-black text-white mr-1.5">{rep.author_name}:</span>
                          <span className="text-slate-200 break-words">{rep.text}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5 text-blue-400" />
                    <span>{currentStoryItem.views?.length || 0} dilihat</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowStoryReplies((v) => !v)}
                    className="flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{(currentStoryItem.replies || []).length} balasan</span>
                  </button>
                </div>
                {onGiveStar &&
                  ![currentStoryItem.author_id, currentStoryItem.author_uuid, currentStoryItem.author_legacy_code]
                    .filter(Boolean)
                    .map(String)
                    .some((id) => viewerIds.includes(id)) && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveStoryGroupIdx(null);
                        onGiveStar({
                          id: currentStoryGroup.author_id,
                          uuid: currentStoryGroup.author_uuid,
                          name: currentStoryGroup.author_name
                        });
                      }}
                      className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Star className="w-3 h-3 fill-amber-300" />
                      <span>Beri Bintang</span>
                    </button>
                  )}
              </div>

              {/* Instagram-style Reply & Like Bar */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={storyReplyText}
                  onChange={(e) => setStoryReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSendStoryReply(currentStoryItem);
                    }
                  }}
                  placeholder={`Balas story ${currentStoryGroup.author_name}...`}
                  className="flex-1 bg-white/10 border border-white/20 focus:border-blue-400 rounded-full px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={sendingStoryReply || !String(storyReplyText || '').trim()}
                  onClick={() => handleSendStoryReply(currentStoryItem)}
                  className="p-2 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition cursor-pointer"
                  title="Kirim Balasan"
                >
                  <Send className="w-4 h-4" />
                </button>
                {(() => {
                  const storyLikes = Array.isArray(currentStoryItem.likes) ? currentStoryItem.likes : [];
                  const isStoryLiked = storyLikes.some((l) => viewerIds.includes(String(l.staffId)));
                  return (
                    <button
                      type="button"
                      onClick={() => handleToggleStoryLike(currentStoryItem)}
                      className={`px-3 py-2 rounded-full border text-xs font-bold flex items-center gap-1 transition cursor-pointer ${
                        isStoryLiked
                          ? 'bg-rose-500/25 border-rose-400 text-rose-300'
                          : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                      }`}
                      title="Sukai Story"
                    >
                      <Heart className={`w-4 h-4 ${isStoryLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
                      {storyLikes.length > 0 && <span>{storyLikes.length}</span>}
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post Likers List Modal */}
      {likesModalPost && (
        <div
          className="fixed inset-0 z-[98] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLikesModalPost(null)}
        >
          <div
            className="bg-[#0e131e] border border-white/15 rounded-3xl max-w-sm w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 fill-rose-400 text-rose-400" />
                <span className="text-sm font-black text-white">
                  Disukai oleh ({(likesModalPost.likes || []).length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLikesModalPost(null)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-3 space-y-2">
              {(likesModalPost.likes || []).map((lk) => (
                <button
                  key={lk.staffId}
                  type="button"
                  onClick={() => {
                    setLikesModalPost(null);
                    if (onVisitProfile) onVisitProfile(lk.staffId);
                  }}
                  className="w-full flex items-center justify-between gap-3 p-2 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-blue-500/20 border border-blue-400/30 overflow-hidden shrink-0 flex items-center justify-center">
                      {lk.staffPhoto ? (
                        <img src={lk.staffPhoto} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-[10px] font-black text-blue-200">{getInitials(lk.staffName)}</span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-white truncate">{lk.staffName}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">{formatRelativeTime(lk.at)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
