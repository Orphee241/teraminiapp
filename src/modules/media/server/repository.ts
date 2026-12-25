import { uploadObject, openOwnedMedia } from './infrastructure'
import { saveMessage } from '../../conversations/server/repository'

/** Media persistence boundary for uploads and attachment metadata. */
export { uploadObject, openOwnedMedia, saveMessage }
