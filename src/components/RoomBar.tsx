import { useState } from 'react';
import {
  Users,
  Link2,
  Check,
  LogOut,
  Crown,
  Wifi,
  WifiOff,
  Loader2,
  Shield,
  Sparkles,
  Pencil,
} from 'lucide-react';
import type { RoomMember, RoomPermission } from '../../shared/types';
import type { ConnectionStatus } from '../hooks/useDrawRoom';

interface RoomBarProps {
  roomId: string | null;
  status: ConnectionStatus;
  latencyMs: number | null;
  members: RoomMember[];
  selfId: string;
  selfName: string;
  isHost: boolean;
  permission: RoomPermission;
  onCreateRoom: () => Promise<string | null>;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSetSelfName: (name: string) => void;
  onChangePermission: (permission: RoomPermission) => void;
}

export function RoomBar({
  roomId,
  status,
  latencyMs,
  members,
  selfId,
  selfName,
  isHost,
  permission,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSetSelfName,
  onChangePermission,
}: RoomBarProps) {
  const [joinInput, setJoinInput] = useState('');
  const [showJoinBox, setShowJoinBox] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(selfName);

  const handleCreate = async () => {
    setCreating(true);
    try {
      await onCreateRoom();
    } finally {
      setCreating(false);
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleSaveName = () => {
    if (nameDraft.trim()) {
      onSetSelfName(nameDraft.trim());
    }
    setEditingName(false);
  };

  if (!roomId) {
    return (
      <div className="relative flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCreate}
          disabled={creating}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 px-3.5 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_rgba(139,92,246,0.4)] transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
        >
          {creating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
          开启多人同步房
        </button>

        {showJoinBox ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinInput.trim()) {
                onJoinRoom(joinInput);
                setShowJoinBox(false);
                setJoinInput('');
              }
            }}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/90 p-1"
          >
            <input
              type="text"
              autoFocus
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
              placeholder="输入房间号"
              maxLength={16}
              className="w-24 sm:w-28 bg-transparent px-2 py-1 font-mono text-xs font-bold uppercase text-white placeholder-slate-500 outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
            >
              进入
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setShowJoinBox(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-200 transition hover:border-amber-400/50 hover:text-amber-200 cursor-pointer"
          >
            <Users className="w-4 h-4" />
            加入房间
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex flex-wrap items-center gap-2">
      {/* Connection & Room Code Pill */}
      <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 backdrop-blur">
        {status === 'connected' ? (
          <Wifi className="w-3.5 h-3.5 text-emerald-400" />
        ) : status === 'connecting' || status === 'reconnecting' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
        ) : (
          <WifiOff className="w-3.5 h-3.5 text-rose-400" />
        )}

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-emerald-200/80">房间</span>
          <span className="font-mono text-xs sm:text-sm font-black tracking-wider text-white">
            {roomId}
          </span>
          {latencyMs !== null && status === 'connected' && (
            <span className="hidden md:inline text-[10px] font-mono text-emerald-300/80">
              {latencyMs}ms
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopyInvite}
          className="ml-1 inline-flex items-center gap-1 rounded-lg bg-emerald-400/20 px-2 py-0.5 text-[11px] font-bold text-emerald-100 hover:bg-emerald-400/30 cursor-pointer"
          title="复制邀请链接发给好友同步抽签"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-300" />
              已复制
            </>
          ) : (
            <>
              <Link2 className="w-3 h-3" />
              邀请链接
            </>
          )}
        </button>
      </div>

      {/* Members Button & Popover */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowMembers((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/40 cursor-pointer"
        >
          <Users className="w-3.5 h-3.5 text-amber-300" />
          <span>{members.length} 人在线</span>
        </button>

        {showMembers && (
          <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-white/15 bg-[#0d1024]/95 p-3.5 shadow-2xl backdrop-blur-xl">
            {/* Self Nickname Editor */}
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <span className="text-xs font-semibold text-slate-400">我的昵称</span>
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveName();
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={20}
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="w-28 rounded-lg border border-amber-400/50 bg-slate-950 px-2 py-0.5 text-xs text-white outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-950 cursor-pointer"
                  >
                    存
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(selfName);
                    setEditingName(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-amber-200 hover:text-amber-100 cursor-pointer"
                >
                  {selfName}
                  <Pencil className="w-3 h-3 opacity-75" />
                </button>
              )}
            </div>

            {/* Host Permission Switch */}
            <div className="mb-3 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300">
                  <Shield className="w-3.5 h-3.5 text-indigo-400" />
                  操作权限
                </span>
                {isHost ? (
                  <select
                    value={permission}
                    onChange={(e) =>
                      onChangePermission(e.target.value as RoomPermission)
                    }
                    className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1 text-[11px] font-semibold text-amber-200 outline-none cursor-pointer"
                  >
                    <option value="everyone">全员自由操作</option>
                    <option value="host_only">仅房主可操作</option>
                  </select>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {permission === 'everyone' ? '全员自由操作' : '仅房主可操作'}
                  </span>
                )}
              </div>
            </div>

            {/* Online Members List */}
            <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl bg-white/[0.03] px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black text-white shadow"
                      style={{ backgroundColor: m.avatarColor }}
                    >
                      {m.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate text-xs font-medium text-slate-100">
                      {m.name}
                      {m.id === selfId && (
                        <span className="ml-1 text-[10px] text-slate-400">(我)</span>
                      )}
                    </span>
                  </div>
                  {m.isHost && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      <Crown className="w-3 h-3" />
                      房主
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Leave Room Button */}
      <button
        type="button"
        onClick={onLeaveRoom}
        title="退出同步房间，回到本地单人模式"
        className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-200 cursor-pointer"
      >
        <LogOut className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">退出</span>
      </button>
    </div>
  );
}
