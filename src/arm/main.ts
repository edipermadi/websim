import { armKit } from '../thumb2'
import { mountReference } from '../thumb2/mount'
import { ARM } from './book'

mountReference(ARM, armKit(ARM))
