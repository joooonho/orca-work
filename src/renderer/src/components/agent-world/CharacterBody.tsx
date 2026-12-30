import { useMemo } from 'react'
import * as THREE from 'three'
import type { WorldRole } from '../../../../shared/agent-world-model'
import { sharedGeometry, sharedMaterial } from './world-static-batch'
import type { CharacterAppearance } from './character-appearance'
import type { CharacterRig } from './character-rig'
import type { FaceExpression } from './character-face'
import type { BodyDims } from './character-traits'
import { bodyMaterial, featureMaterial, standInMaterial } from './character-geometry'
import { EYE_Y, FACE_Z, eyesGeometry, faceGeometry, headGeometry } from './character-head-parts'
import {
  forearmGeometry,
  shinGeometry,
  standInGeometry,
  thighGeometry,
  torsoGeometry,
  upperArmGeometry
} from './character-parts'

export type RigRef = <K extends keyof CharacterRig>(
  key: K
) => (node: CharacterRig[K] | null) => void

/** Forearms twist on their folded axis (see animateRig), so Y applies after the X flex. */
const FOREARM_ROTATION: [number, number, number, THREE.EulerOrder] = [0, 0, 0, 'YXZ']

function Part({ geometry }: { geometry: THREE.BufferGeometry }): React.JSX.Element {
  // Why: geometries are baked and cached scene-wide; unmounting a worker must not free them.
  return <mesh geometry={geometry} material={bodyMaterial()} castShadow dispose={null} />
}

/**
 * Full articulated worker: hips → legs (thigh, shin + shoe) and torso → arms (upper arm,
 * forearm + hand) and head. Each bone draws one baked mesh; joints are registered through
 * `set` for animateRig.
 */
export function CharacterBody({
  look,
  dims,
  role,
  stateColor,
  expression,
  scale,
  set
}: {
  look: CharacterAppearance
  dims: BodyDims
  role: WorldRole
  stateColor: string
  expression: FaceExpression
  scale: number
  set: RigRef
}): React.JSX.Element {
  const geo = useMemo(
    () => ({
      thigh: thighGeometry(look, dims),
      shin: shinGeometry(look, dims),
      upper: upperArmGeometry(look, dims),
      foreL: forearmGeometry(look, dims, -1),
      foreR: forearmGeometry(look, dims, 1),
      head: headGeometry(look)
    }),
    [look, dims]
  )
  const torso = useMemo(
    () => torsoGeometry(look, dims, role, stateColor),
    [look, dims, role, stateColor]
  )
  return (
    <group scale={scale}>
      <group ref={set('hips')} position={[0, dims.standHip, 0]}>
        {([-1, 1] as const).map((side) => (
          <group
            key={side}
            ref={set(side < 0 ? 'thighL' : 'thighR')}
            position={[side * dims.hipX, 0, 0]}
          >
            <Part geometry={geo.thigh} />
            <group ref={set(side < 0 ? 'shinL' : 'shinR')} position={[0, -dims.thigh, 0]}>
              <Part geometry={geo.shin} />
            </group>
          </group>
        ))}
        <group ref={set('torso')}>
          <Part geometry={torso} />
          {([-1, 1] as const).map((side) => (
            <group
              key={side}
              ref={set(side < 0 ? 'armL' : 'armR')}
              position={[side * dims.shoulderX, dims.shoulderY, 0]}
            >
              <Part geometry={geo.upper} />
              <group
                ref={set(side < 0 ? 'foreL' : 'foreR')}
                position={[0, -dims.upperArm, 0]}
                rotation={FOREARM_ROTATION}
              >
                <Part geometry={side < 0 ? geo.foreL : geo.foreR} />
                {side > 0 ? <HandProps forearm={dims.forearm} set={set} /> : null}
              </group>
            </group>
          ))}
          <group ref={set('head')} position={[0, dims.headY, 0]}>
            <Part geometry={geo.head} />
            <mesh
              ref={set('eyes')}
              position={[0, EYE_Y, FACE_Z]}
              geometry={eyesGeometry()}
              material={featureMaterial()}
              dispose={null}
            />
            <mesh geometry={faceGeometry(expression)} material={featureMaterial()} dispose={null} />
          </group>
        </group>
      </group>
    </group>
  )
}

/** Coffee cup and handset held in the right hand; animateRig toggles them. */
function HandProps({ forearm, set }: { forearm: number; set: RigRef }): React.JSX.Element {
  return (
    <>
      {/* Why: local +z is up while the forearm points forward, so the cup stands upright. */}
      <mesh
        ref={set('cup')}
        position={[0, -forearm, 0.06]}
        rotation={[Math.PI / 2, 0, 0]}
        geometry={sharedGeometry(
          'char-cup',
          () => new THREE.CylinderGeometry(0.045, 0.04, 0.1, 10)
        )}
        material={sharedMaterial({ color: '#f5f5f4' })}
        visible={false}
        dispose={null}
      />
      <mesh
        ref={set('phone')}
        position={[0.02, -forearm + 0.02, 0.04]}
        geometry={sharedGeometry('char-handset', () => new THREE.BoxGeometry(0.045, 0.17, 0.05))}
        material={sharedMaterial({ color: '#111827', roughness: 0.4 })}
        visible={false}
        dispose={null}
      />
    </>
  )
}

/**
 * Far-away stand-in: the same silhouette (legs, waist, shoulders, neck, head, hair, status
 * chip) baked into one mesh with no rig and no shadows.
 */
export function CharacterStandIn({
  look,
  dims,
  stateColor,
  scale
}: {
  look: CharacterAppearance
  dims: BodyDims
  stateColor: string
  scale: number
}): React.JSX.Element {
  return (
    <mesh
      scale={scale}
      geometry={standInGeometry(look, dims, stateColor)}
      material={standInMaterial()}
      dispose={null}
    />
  )
}
