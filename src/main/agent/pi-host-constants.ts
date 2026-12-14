/** Kept free of dependencies so the Pi Host bootstrap does not load zod. */
export const PI_HOST_PROTOCOL = 'goodbuddy-pi-host'
export const PI_HOST_PROTOCOL_VERSION = 1

/** Pi's native tools used by both the chat Host and the native terminal client. */
export const PI_NATIVE_TOOLS = process.platform === 'win32'
  ? ['read', 'powershell', 'edit', 'write', 'grep', 'find', 'ls']
  : ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls']
