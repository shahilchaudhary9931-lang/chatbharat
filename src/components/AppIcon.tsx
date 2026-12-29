import type { ReactNode } from "react";
import {
  Bell, BellOff, BookOpen, Ban, CheckCheck, CircleHelp, FilePenLine, Gamepad2, Globe, ImageIcon, Info, Keyboard,
  KeyRound, LifeBuoy, Link2, Lock, LockKeyhole, LogOut, Mail, Map as MapIcon, MapPin, Megaphone, Moon, Palette, Pin, Plus, ShieldCheck,
  Radio, SlidersHorizontal, Undo2, User, UserX, Users, Volume1, Volume2, type LucideIcon,
  Clock, Hourglass, ArrowLeft, Car, Dices, Ghost, Play, Target, Trophy, Circle, CircleDot, Download, Eye, MessageSquareWarning, Monitor, Phone, Pointer, Siren, Smartphone, TriangleAlert, Upload,
} from "lucide-react";

/** One uniform icon style for the whole app: 20px, 1.9 stroke, rounded caps (Lucide). */
export const ICON_PROPS = { size: 20, strokeWidth: 1.9 } as const;

export const EMOJI_ICONS: Record<string, LucideIcon> = {
  "👤": User, "⚙️": SlidersHorizontal, "🎨": Palette, "🔒": Lock, "🛡️": ShieldCheck, "🚫": UserX, "🛟": LifeBuoy,
  "🔑": KeyRound, "🚪": LogOut, "↩️": Undo2, "✓✓": CheckCheck, "⌨️": Keyboard, "🔐": LockKeyhole, "📝": FilePenLine,
  "📚": BookOpen, "ℹ️": Info, "✉️": Mail, "🌙": Moon, "🌐": Globe, "🔔": Bell, "🔕": BellOff, "❓": CircleHelp,
  "🎮": Gamepad2, "📌": Pin, "🖼️": ImageIcon, "🔗": Link2, "📢": Megaphone, "👥": Users, "➕": Plus, "🔈": Volume1, "🔊": Volume2,
  "📡": Radio, "📍": MapPin, "🗺️": MapIcon, "ban": Ban, "🔏": ShieldCheck, "⏳": Hourglass, "🕒": Clock,
  "🖥️": Monitor, "📱": Smartphone, "🟢": CircleDot, "⭕": Circle, "📞": Phone, "📤": Upload, "📥": Download, "👆": Pointer,
  "🚨": Siren, "⚠️": TriangleAlert, "🤬": MessageSquareWarning, "🕵️": Eye, "👀": Eye,
  "🎲": Dices, "🎯": Target, "🏎️": Car, "👻": Ghost, "🏆": Trophy, "▶": Play, "←": ArrowLeft,
};

/** Soft, theme-tinted 36px circular badge holding a monochrome icon. `icon` may be an emoji key (mapped) or any node. */
export function IconBadge({ icon, danger, className = "" }: { icon: ReactNode; danger?: boolean; className?: string }) {
  let node: ReactNode = icon;
  if (typeof icon === "string") {
    const I = EMOJI_ICONS[icon];
    node = I ? <I {...ICON_PROPS} aria-hidden /> : <span className="text-base leading-none">{icon}</span>;
  }
  return (
    <span
      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${danger ? "text-destructive" : "text-primary"} ${className}`}
      style={{ background: `color-mix(in oklab, var(${danger ? "--color-destructive" : "--color-primary"}) 14%, transparent)` }}
    >
      {node}
    </span>
  );
}

/** Small inline icon for buttons/menus (18px). */
export function Ic({ e, size = 18, className }: { e: string; size?: number; className?: string }) {
  const I = EMOJI_ICONS[e];
  return I ? <I size={size} strokeWidth={1.9} className={className} aria-hidden /> : <span className={className}>{e}</span>;
}
