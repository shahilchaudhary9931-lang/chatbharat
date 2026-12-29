import { PinLockScreen } from "@/components/PinLockScreen";
import { usePinLock } from "@/lib/usePinLock";

/** Mounted once at the root: shows the lock screen whenever the app is locked. All logic lives in usePinLock. */
export function AppLockGate() {
  const lock = usePinLock();
  if (!lock.locked) return null;
  return <PinLockScreen lock={lock} />;
}
