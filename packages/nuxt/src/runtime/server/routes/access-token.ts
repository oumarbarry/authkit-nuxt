import { defineHandler } from 'nuxt/server'
import { useAuthKit } from '../utils/authkit'

export default defineHandler(event => useAuthKit().handlers.accessToken(event))
