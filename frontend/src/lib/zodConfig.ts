import { z } from 'zod'

// The CSP forbids eval, and zod 4 otherwise probes `new Function` to decide
// whether to compile its validators; the probe is caught, but the browser still
// reports it as a policy violation. main.tsx imports this before anything that
// defines a schema.
z.config({ jitless: true })
