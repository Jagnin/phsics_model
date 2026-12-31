import { Vector3 } from 'three'

export const rot = (degrees: number) => (degrees * Math.PI) / 180
export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
export const plus = (p: Vector3, u: Vector3, k = 1) => p.clone().addScaledVector(u, k)
export const axis = (a: number) => V(Math.cos(a), Math.sin(a))
export const normal = (a: number) => V(-Math.sin(a), Math.cos(a))
