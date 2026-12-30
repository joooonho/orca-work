import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'

/** Frame interval while the Agent World window is focused and the camera is still (~30 fps). */
export const FOCUSED_FRAME_MS = 33
/** Frame interval while the Agent World window is visible but not focused. */
export const BACKGROUND_FRAME_MS = 66
/** After this long without focus the popout is treated as a glanceable wallpaper. */
export const BACKGROUND_IDLE_AFTER_MS = 30_000
/** ~4 fps: agents still visibly move, but an always-open window stops pinning a core. */
export const BACKGROUND_IDLE_FRAME_MS = 250
/** Frames stay uncapped this long after the last drag, wheel, damping or glide step. */
export const INTERACTION_GRACE_MS = 300

/** Frame interval for an unfocused-but-visible window that lost focus `blurredForMs` ago. */
export function backgroundFrameMs(blurredForMs: number): number {
  return blurredForMs >= BACKGROUND_IDLE_AFTER_MS ? BACKGROUND_IDLE_FRAME_MS : BACKGROUND_FRAME_MS
}

export type FrameState = {
  hidden: boolean
  focused: boolean
  /** Time since the window lost focus (ignored while focused). */
  blurredForMs: number
  interacting: boolean
}

/** Frame interval for the window state: null = stop drawing, 0 = every display frame. */
export function frameIntervalMs(state: FrameState): number | null {
  if (state.hidden) {
    return null
  }
  if (state.interacting) {
    return 0
  }
  return state.focused ? FOCUSED_FRAME_MS : backgroundFrameMs(state.blurredForMs)
}

/** A drag/wheel is held, or the camera moved (damping, glides) within the grace period. */
export function isInteracting(dragging: boolean, sinceCameraMovedMs: number): boolean {
  return dragging || sinceCameraMovedMs < INTERACTION_GRACE_MS
}

/** drei PerformanceMonitor's default bounds, scaled down to a lower frame cap. */
export function monitorBounds(refreshrate: number, capFps: number): [number, number] {
  const [lower, upper] = refreshrate > 100 ? [60, 100] : [40, 60]
  if (capFps >= upper) {
    return [lower, upper]
  }
  return [(capFps * lower) / upper, capFps]
}

/**
 * Lets PerformanceMonitor judge frame rate against the throttle's cap. Why: it measures fps,
 * so a 30 fps cap (or 15/4 fps in the background) read as a slow GPU and stepped quality down.
 */
export class FramePace {
  private capFps = Infinity
  private uncapped = false
  /** Lowest cap seen since the monitor last read its bounds (one sampling window). */
  private lowestFps = Infinity

  /** Timer interval in ms; 0 = uncapped, null = hidden (nothing is sampled). */
  setCap(ms: number | null): void {
    if (ms === null) {
      return
    }
    this.capFps = ms > 0 ? 1000 / ms : Infinity
    this.track()
  }

  setUncapped(uncapped: boolean): void {
    if (uncapped !== this.uncapped) {
      this.uncapped = uncapped
      this.track()
    }
  }

  /** PerformanceMonitor `bounds`; drei calls it once per sampling window. */
  readonly bounds = (refreshrate: number): [number, number] => {
    const bounds = monitorBounds(refreshrate, this.lowestFps)
    this.lowestFps = this.current()
    return bounds
  }

  private current(): number {
    return this.uncapped ? Infinity : this.capFps
  }

  private track(): void {
    this.lowestFps = Math.min(this.lowestFps, this.current())
  }
}

type WindowState = { hidden: boolean; focused: boolean; since: number }

/**
 * Why: the office animates forever, so an open popout kept rendering at the display rate.
 * Hidden → stop rendering; focused → ~30 fps; visible but unfocused → ~15 fps, then ~4 fps
 * after 30 s. While the camera is dragged, zoomed or gliding (OrbitControls start/change/end;
 * glides drive `controls.update()`, which fires `change`) every frame is drawn, until
 * INTERACTION_GRACE_MS after it settles.
 */
export function FrameThrottle({ pace }: { pace: FramePace }): null {
  const setFrameloop = useThree((s) => s.setFrameloop)
  const getState = useThree((s) => s.get)
  const invalidate = useThree((s) => s.invalidate)
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const win = useRef<WindowState>({ hidden: false, focused: true, since: 0 })
  const camera = useRef({ dragging: false, movedAt: -Infinity })

  useEffect(() => {
    if (!controls) {
      return
    }
    const moved = (): void => {
      camera.current.movedAt = performance.now()
      invalidate()
    }
    const start = (): void => {
      camera.current.dragging = true
      moved()
    }
    const end = (): void => {
      camera.current.dragging = false
      moved()
    }
    controls.addEventListener('start', start)
    controls.addEventListener('change', moved)
    controls.addEventListener('end', end)
    return () => {
      controls.removeEventListener('start', start)
      controls.removeEventListener('change', moved)
      controls.removeEventListener('end', end)
    }
  }, [controls, invalidate])

  useFrame(() => {
    const w = win.current
    const now = performance.now()
    const interacting = isInteracting(camera.current.dragging, now - camera.current.movedAt)
    pace.setUncapped(interacting)
    const ms = frameIntervalMs({
      hidden: w.hidden,
      focused: w.focused,
      blurredForMs: now - w.since,
      interacting
    })
    if (ms === 0) {
      invalidate()
    }
  })

  useEffect(() => {
    let timer: number | null = null
    let idleTimer: number | null = null
    const stopTimers = (): void => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer)
        idleTimer = null
      }
    }
    const run = (ms: number | null): void => {
      pace.setCap(ms)
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
      const mode = ms === null ? 'never' : 'demand'
      // Why: setFrameloop restarts the clock, so a redundant call jumps every elapsedTime animation.
      if (getState().frameloop !== mode) {
        setFrameloop(mode)
      }
      if (ms !== null) {
        timer = window.setInterval(() => invalidate(), ms)
      }
    }
    const apply = (): void => {
      stopTimers()
      const state: FrameState = {
        hidden: document.hidden,
        focused: document.hasFocus(),
        blurredForMs: 0,
        interacting: false
      }
      win.current = { hidden: state.hidden, focused: state.focused, since: performance.now() }
      // Why: an orbit drag cut off by a blur may never deliver its `end`.
      if (state.hidden || !state.focused) {
        camera.current.dragging = false
      }
      run(frameIntervalMs(state))
      invalidate()
      if (!state.hidden && !state.focused) {
        // Why: a popout left open on a second monitor for hours rendered 15 fps forever.
        idleTimer = window.setTimeout(() => {
          idleTimer = null
          run(frameIntervalMs({ ...state, blurredForMs: BACKGROUND_IDLE_AFTER_MS }))
        }, BACKGROUND_IDLE_AFTER_MS)
      }
    }
    apply()
    window.addEventListener('focus', apply)
    window.addEventListener('blur', apply)
    document.addEventListener('visibilitychange', apply)
    return () => {
      stopTimers()
      window.removeEventListener('focus', apply)
      window.removeEventListener('blur', apply)
      document.removeEventListener('visibilitychange', apply)
      setFrameloop('always')
    }
  }, [setFrameloop, getState, invalidate, pace])
  return null
}
