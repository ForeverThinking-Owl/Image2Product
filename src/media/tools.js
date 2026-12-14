import { registerDiagnostics } from './doctor.js'
import { registerRecognition } from './recognition.js'
import { registerPrompts } from './prompts.js'
import { registerStatus } from './status.js'
import { registerCards } from './cards.js'
import { registerTripo } from './tripo.js'
import { registerModelReview } from './review.js'
import { registerDelivery } from './delivery.js'
import { registerScale } from './scale.js'
import { registerRelief } from './relief.js'
import { registerPatterns } from './patterns.js'
import { blenderClient } from './blender.js'
import { tripoClient } from './tripo-client.js'

// Existing run-based tools share the same journal, locks and storage as other adapters.
export function registerMediaTools(context) {
  const services = {...context, ...blenderClient(context.config), ...tripoClient(context.config)}
  registerDiagnostics(services)
  registerRecognition(services)
  registerPrompts(services)
  registerStatus(services)
  registerCards(services)
  registerTripo(services)
  registerModelReview(services)
  registerDelivery(services)
  registerScale(services)
  registerRelief(services)
  registerPatterns(services)
}
