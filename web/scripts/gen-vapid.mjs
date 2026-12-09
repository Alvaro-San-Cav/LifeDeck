#!/usr/bin/env node
// Genera un par de claves VAPID (P-256) en base64url, compatible con web-push.
// Uso: node scripts/gen-vapid.mjs
import { generateKeyPairSync } from 'node:crypto'

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const pub = publicKey.export({ format: 'jwk' })
const priv = privateKey.export({ format: 'jwk' })

const fromB64url = (s) => Buffer.from(s, 'base64url')
// Clave pública "raw" sin comprimir: 0x04 || X (32) || Y (32) = 65 bytes
const rawPublic = Buffer.concat([Buffer.from([0x04]), fromB64url(pub.x), fromB64url(pub.y)])
const rawPrivate = fromB64url(priv.d) // 32 bytes

if (rawPublic.length !== 65 || rawPrivate.length !== 32) {
  throw new Error('Longitud de clave inesperada')
}

const publicB64 = rawPublic.toString('base64url')
const privateB64 = rawPrivate.toString('base64url')

console.log(`# Cliente (web/.env.local y Vercel)
VITE_VAPID_PUBLIC_KEY=${publicB64}

# Edge Function (supabase secrets set ...)
VAPID_PUBLIC_KEY=${publicB64}
VAPID_PRIVATE_KEY=${privateB64}
VAPID_SUBJECT=mailto:tu-email@ejemplo.com`)
