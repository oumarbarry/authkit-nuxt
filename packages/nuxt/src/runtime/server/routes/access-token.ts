import { defineEventHandler } from 'nuxt/server'
import { useAuthKit } from '../utils/authkit'

export default defineEventHandler(event => useAuthKit().handlers.accessToken(event))
