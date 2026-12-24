import { defineHandler } from 'nitro/h3'
import { useAuthKit } from './server'

export const signIn = defineHandler(event => useAuthKit().handlers.signIn(event))
export const signUp = defineHandler(event => useAuthKit().handlers.signUp(event))
export const callback = defineHandler(event => useAuthKit().handlers.callback(event))
export const signOut = defineHandler(event => useAuthKit().handlers.signOut(event))
export const session = defineHandler(event => useAuthKit().handlers.session(event))
export const refresh = defineHandler(event => useAuthKit().handlers.refresh(event))
export const accessToken = defineHandler(event => useAuthKit().handlers.accessToken(event))
