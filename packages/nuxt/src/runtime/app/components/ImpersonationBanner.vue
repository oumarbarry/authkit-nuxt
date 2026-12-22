<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRuntimeConfig } from '#imports'

const props = defineProps<{
  side: 'top' | 'bottom'
  email: string
  returnTo?: string
  organizationName?: string
}>()

const { routes } = useRuntimeConfig().public.authkit
const minimized = ref(false)

const action = computed(() => props.returnTo
  ? `${routes.signOut}?${new URLSearchParams({ returnTo: props.returnTo })}`
  : routes.signOut as string)
</script>

<template>
  <div
    data-workos-impersonation-root=""
    class="wi-root"
    :class="`wi-${side}`"
    :style="{ '--wi-minimized': minimized ? 1 : 0 }"
  >
    <div class="wi-frame" />
    <div class="wi-bar">
      <form
        class="wi-panel"
        method="post"
        :action="action"
        :inert="minimized"
      >
        <p class="wi-text">
          You are impersonating <b>{{ email }}</b>
          <template v-if="organizationName">
            within the <b>{{ organizationName }}</b> organization
          </template>
        </p>
        <button
          type="submit"
          class="wi-button wi-stop"
        >
          Stop
        </button>
        <button
          type="button"
          class="wi-button wi-icon"
          aria-label="Minimize"
          @click="minimized = true"
        >
          {{ side === 'top' ? '↗' : '↘' }}
        </button>
      </form>
      <div
        class="wi-restore"
        :inert="!minimized"
      >
        <button
          type="button"
          class="wi-button wi-icon"
          aria-label="Show impersonation banner"
          @click="minimized = false"
        >
          {{ side === 'top' ? '↙' : '↖' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wi-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 9999;
  --wi-s: min(max(var(--workos-impersonation-size, 4px), 2px), 15px);
  --wi-bgc: var(--workos-impersonation-background-color, #fce654);
  --wi-c: var(--workos-impersonation-color, #1a1600);
  --wi-bc: var(--workos-impersonation-border-color, #e0c36c);
  --wi-bw: var(--workos-impersonation-border-width, 1px);
  --wi-ease: 500ms cubic-bezier(0.16, 1, 0.3, 1);
}

.wi-frame {
  --wi-frame-size: calc(var(--wi-s) * (1 - var(--wi-minimized)) + var(--wi-minimized) * var(--wi-bw) * -1);
  position: absolute;
  inset: calc(var(--wi-frame-size) * -1);
  border-radius: calc(var(--wi-frame-size) * 3);
  box-shadow:
    inset 0 0 0 calc(var(--wi-frame-size) * 2) var(--wi-bgc),
    inset 0 0 0 calc(var(--wi-frame-size) * 2 + var(--wi-bw)) var(--wi-bc);
  transition: all var(--wi-ease);
}

.wi-bar {
  display: flex;
  justify-content: center;
  position: fixed;
  left: 0;
  right: 0;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  font-size: calc(12px + var(--wi-s) * 0.5);
  line-height: 1.4;
}

.wi-top .wi-bar { top: var(--wi-s); }
.wi-bottom .wi-bar { bottom: var(--wi-s); }

.wi-panel {
  display: flex;
  align-items: baseline;
  position: relative;
  margin: 0 calc(var(--wi-s) * 2);
  padding: 0 var(--wi-s);
  pointer-events: auto;
  background-color: var(--wi-bgc);
  border: 0 solid var(--wi-bc);
  border-left-width: var(--wi-bw);
  border-right-width: var(--wi-bw);
  transition: all var(--wi-ease);
  transform: translateX(calc(var(--wi-minimized) * (var(--wi-s) * 10 - 5%)));
  opacity: calc(1 - var(--wi-minimized));
  z-index: calc(1 - var(--wi-minimized));
}

.wi-top .wi-panel {
  padding-bottom: var(--wi-s);
  border-bottom-width: var(--wi-bw);
  border-bottom-left-radius: var(--wi-s);
  border-bottom-right-radius: var(--wi-s);
}

.wi-bottom .wi-panel {
  padding-top: var(--wi-s);
  border-top-width: var(--wi-bw);
  border-top-left-radius: var(--wi-s);
  border-top-right-radius: var(--wi-s);
}

.wi-text {
  all: unset;
  color: var(--wi-c);
  text-wrap: balance;
  margin-left: var(--wi-s);
}

.wi-restore {
  position: fixed;
  right: var(--wi-s);
  padding: var(--wi-s);
  pointer-events: auto;
  background-color: var(--wi-bgc);
  border: var(--wi-bw) solid var(--wi-bc);
  border-radius: var(--wi-s);
  transition: all var(--wi-ease);
  transform: translateX(calc((1 - var(--wi-minimized)) * var(--wi-s) * -5));
  opacity: var(--wi-minimized);
  z-index: var(--wi-minimized);
}

.wi-top .wi-restore { top: var(--wi-s); }
.wi-bottom .wi-restore { bottom: var(--wi-s); }

.wi-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  height: 1.714em;
  padding: 0 0.6em;
  font-family: inherit;
  font-size: inherit;
  border-radius: min(max(calc(var(--wi-s) * 0.6), 1px), 7px);
  border: none;
  background-color: var(--wi-c);
  color: white;
  cursor: pointer;
}

.wi-stop {
  margin-left: calc(var(--wi-s) * 2);
  margin-right: var(--wi-s);
}

.wi-icon {
  padding: 0;
  width: 1.714em;
}
</style>
