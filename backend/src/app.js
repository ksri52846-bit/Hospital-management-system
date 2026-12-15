import express from 'express'
import { reportRoutes } from './modules/reports/routes.js'
import { billingRoutes } from './modules/billing/routes.js'
import { createBilling } from './modules/billing/service.js'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import helmet from 'helmet'
import { auditDenials } from './middleware/audit.js'
import { errorHandler, missing, requestContext } from './middleware/http.js'
import { developmentMailer } from './modules/authentication/gmail.js'
import { authRoutes } from './modules/authentication/routes.js'
import { createAuth } from './modules/authentication/service.js'
import { clinicalRoutes } from './modules/clinical/routes.js'
import { createClinical } from './modules/clinical/service.js'
import { pharmacyRoutes } from './modules/pharmacy/routes.js'
import { createPharmacy } from './modules/pharmacy/service.js'
import { schedulingRoutes } from './modules/scheduling/routes.js'
import { createScheduling } from './modules/scheduling/service.js'
import { wardNursingRoutes } from './modules/ward-nursing/routes.js'
import { createWardNursing } from './modules/ward-nursing/service.js'
import { theatreEmergencyRoutes } from './modules/theatre-emergency/routes.js'
import { createTheatreEmergency } from './modules/theatre-emergency/service.js'
import { emergencyRoutes } from './modules/theatre-emergency/emergency-routes.js'
import { createEmergency } from './modules/theatre-emergency/emergency-service.js'
import { userRoutes } from './modules/users/routes.js'
import { createUsers } from './modules/users/service.js'
import { findPassword, getIdentity, lockUser, updateUser } from './modules/users/repository.js'

export async function createApp({ pool, reportPool, settings, localUi = false, deliver = developmentMailer(settings) }) {
  const app = express()
  const auth = await createAuth({ pool, settings, deliver, identities: { findPassword, getIdentity, lockUser, updateUser } })
  const users = createUsers({ pool, auth })
  app.disable('x-powered-by')
  app.use(requestContext, helmet({
    strictTransportSecurity: settings.NODE_ENV === 'production'
      ? { maxAge: 31536000, includeSubDomains: false }
      : false,
  }), cors({
    origin: (origin, callback) => callback(null, origin === settings.CORS_ORIGIN),
    credentials: true,
    allowedHeaders: ['Authorization', 'Content-Type', 'X-CarePlus-Request', 'Idempotency-Key'],
  }))
  app.use(express.json({ limit: '16kb' }))
  app.use('/api/v1/auth', authRoutes(auth, settings.CORS_ORIGIN))
  app.use('/api/v1', userRoutes(users, auth))
  app.use('/api/v1', reportRoutes({ pool, reportPool, auth }))
  const scheduling = createScheduling({ pool, auth, timeZone: settings.HOSPITAL_TIME_ZONE })
  const ward = createWardNursing({ pool, auth })
  app.use('/api/v1', schedulingRoutes(scheduling, auth))
  app.use('/api/v1', billingRoutes(createBilling({ pool, auth, patients: scheduling }), auth))
  app.use('/api/v1', clinicalRoutes(createClinical({ pool, auth }), auth))
  app.use('/api/v1', pharmacyRoutes(createPharmacy({ pool, auth, timeZone: settings.HOSPITAL_TIME_ZONE }), auth))
  app.use('/api/v1', wardNursingRoutes(ward, auth))
  app.use('/api/v1', theatreEmergencyRoutes(createTheatreEmergency({ pool, auth, timeZone: settings.HOSPITAL_TIME_ZONE }), auth))
  app.use('/api/v1', emergencyRoutes(createEmergency({ pool, auth, patients: scheduling, ward }), auth))
  if (localUi && settings.NODE_ENV === 'development') {
    const dist = fileURLToPath(new URL('../../frontend/dist-local/', import.meta.url))
    app.get(/^\/assets\/[\w.-]+\.(js|css)$/, (req, res) => res.sendFile(req.path.slice(1), { root: dist }))
    app.get(/^\/(?!api(?:\/|$)|assets(?:\/|$))[\w/-]*$/i, (_req, res) => res.sendFile('index.html', { root: dist }))
  }
  app.use(() => { throw missing() })
  app.use(auditDenials(pool), errorHandler)
  return app
}
