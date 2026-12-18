import { Router } from 'express';
import jetValidator from 'jet-validator';

import adminMw from './middleware/adminMw';
import Paths from '../constants/Paths';
import User from '@src/models/User';
import AuthRoutes from './AuthRoutes';
import UserRoutes from './UserRoutes';
import SpecializationRoutes from './SpecializationRoutes';
import VitalRoutes from './PatientVitalRoutes';
import DiagnosticRoutes from './PatientDiagnosticsRoutes';
import ConfigRoutes from './ConfigRoutes';
import LanguageRoutes from './LanguageRoutes';
import PatientRegistrationRoutes from './PatientRegistrationRoutes';
import authMw from './middleware/authMw';
import ThemeConfigRoutes from './ThemeConfigRoutes';
import multer from 'multer';
import fs from 'fs';
import WebrtcRoutes from './WebrtcRoutes';
import FeaturesRoutes from './FeaturesRoutes';
import PatientVisitSummaryRoutes from './PatientVisitSummaryRoutes';
import SidebarMenuRoutes from './SidebarMenuRoutes';
import PatientDetailsRoutes from './PatientDetailsRoutes';
import PatientVisitSectionsRoutes from './PatientVisitSectionsRoutes';
import RoasterQuestionnaireRoutes from './RoasterQuestionnaireRoutes';
import DropdownRoutes from './DropdownRoutes';
import AILLMRoutes from './AILLMRoutes';
import HomeScreenRoutes from './HomeScreenRoutes';
import AILLMRecordingRoutes from './AILLMRecordingRoutes';
import PrescriptionNotesRoutes from './PrescriptionNotesRoutes';
import AILLMVoiceTranscriptRoutes from './AILLMVoiceTranscriptRoutes';

// **** Variables **** //

const apiRouter = Router(),
  validate = jetValidator();
const imageUploadPath = 'dist/public/assets/images';
const slideImageUploadPath = 'dist/public/assets/images/slides';

// **** Setup AuthRouter **** //

const authRouter = Router();

// Login user
authRouter.post(
  Paths.Auth.Login,
  validate('email', 'password'),
  AuthRoutes.login,
);

// Logout user
authRouter.get(
  Paths.Auth.Logout,
  AuthRoutes.logout,
);

// Add AuthRouter
// apiRouter.use(Paths.Auth.Base, authRouter);


// ** Add UserRouter ** //

const userRouter = Router();

// Get all users
userRouter.get(
  Paths.Users.Get,
  UserRoutes.getAll,
);

// Add one user
userRouter.post(
  Paths.Users.Add,
  validate(['user', User.isUser]),
  UserRoutes.add,
);

// Update one user
userRouter.put(
  Paths.Users.Update,
  validate(['user', User.isUser]),
  UserRoutes.update,
);

// Delete one user
userRouter.delete(
  Paths.Users.Delete,
  validate(['id', 'number', 'params']),
  UserRoutes.delete,
);

// Add UserRouter
// apiRouter.use(Paths.Users.Base, adminMw, userRouter);


// **** Setup SpecializationRouter **** //

const specializationRouter = Router();

// Get all specializations
specializationRouter.get(
  Paths.Specializations.Get,
  SpecializationRoutes.getAll,
);

// Update one specialization status
specializationRouter.put(
  Paths.Specializations.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  SpecializationRoutes.updateIsEnabled,
);

// Add SpecializationRouter
apiRouter.use(Paths.Specializations.Base, authMw, specializationRouter);

// **** Setup ConfigRouter **** //

const configRouter = Router();

// Get config
configRouter.get(
  Paths.Config.Get,
  ConfigRoutes.getConfig,
);

// Get published config
configRouter.get(
  Paths.Config.GetPublished,
  ConfigRoutes.getPublishedConfig,
);

// Publish configuration
configRouter.post(
  Paths.Config.Publish,
  authMw,
  ConfigRoutes.publish,
);

// Add ConfigRouter
apiRouter.use(Paths.Config.Base, configRouter);

// **** Setup LanguageRouter **** //

const languageRouter = Router();
const publicLanguageRouter = Router();
// Get all languages
languageRouter.get(
  Paths.Languages.Get,
  LanguageRoutes.getAll,
);

publicLanguageRouter.get(
  Paths.Languages.GetEnabledLanguages,
  LanguageRoutes.getallEnabledLanguages,
)

// Update language status
languageRouter.put(
  Paths.Languages.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  LanguageRoutes.updateIsEnabled,
);

// Set as default language
languageRouter.put(
  Paths.Languages.Default,
  validate(['id', 'number', 'params']),
  LanguageRoutes.setDefault,
);

publicLanguageRouter.get(
  Paths.Languages.GetEnabledLanguages,
  LanguageRoutes.getallEnabledLanguages,
);
// Update platform 
languageRouter.put(
  Paths.Languages.UpdatePlatform,
  LanguageRoutes.updatePlatform,
);
// Add LanguageRouter
apiRouter.use(Paths.Languages.Base, publicLanguageRouter);
apiRouter.use(Paths.Languages.Base, authMw, languageRouter);

// **** Setup PatientRegistrationRouter **** //

const patientRegistrationRouter = Router();

// Get all patient registration fields
patientRegistrationRouter.get(
  Paths.PatientResgistration.Get,
  PatientRegistrationRoutes.getAll,
);

// Update patient registration field enabled status
patientRegistrationRouter.put(
  Paths.PatientResgistration.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  PatientRegistrationRoutes.updateIsEnabled,
);

// Update patient registration field mandatory status
patientRegistrationRouter.put(
  Paths.PatientResgistration.updateIsMandatory,
  validate(['id', 'number', 'params'],['is_mandatory', 'boolean', 'body']),
  PatientRegistrationRoutes.updateIsMandatory,
);

// Update patient registration field editable status
patientRegistrationRouter.put(
  Paths.PatientResgistration.updateIsEditable,
  validate(['id', 'number', 'params'],['is_editable', 'boolean', 'body']),
  PatientRegistrationRoutes.updateIsEditable,
);

// Add PatientRegistrationRouter
apiRouter.use(Paths.PatientResgistration.Base, authMw, patientRegistrationRouter);


// **** Setup Theme config **** //

const themeConfigRouter = Router();

// Upload folders are relative to the service's working directory and may not exist there yet
// (fresh dist, different start dir) — create them so the upload doesn't fail with ENOENT.
const ensureDir = (dir: string): string => {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const uploadConfigImage = multer({ storage: multer.diskStorage({
    destination: function (req, file, cb) {
      cb(null, ensureDir(imageUploadPath))
    },
    filename: function (req, file, cb) {
      const filePrefix = req.body.key ? req.body.key : 'image';
      const filename = `${filePrefix}-${new Date().valueOf()}.${file.originalname.split('.').pop()}`;
      cb(null, filename);
    }
  }) 
});

const uploadSlideImage = multer({ storage: multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, ensureDir(slideImageUploadPath))
  },
  filename: function (req, file, cb) {
    const filePrefix = 'slide';
    const filename = `${filePrefix}-${new Date().valueOf()}.${file.originalname.split('.').pop()}`;
    cb(null, filename);
  }
}) 
});

// Get all theme config
themeConfigRouter.get(
  Paths.ThemeConfig.Get,
  ThemeConfigRoutes.getAll,
);

// Update theme config
themeConfigRouter.put(
  Paths.ThemeConfig.updateThemeConfig,
  uploadConfigImage.single('file'),
  ThemeConfigRoutes.updateThemeConfig,
);

// Upload Image for Slider
themeConfigRouter.put(
  Paths.ThemeConfig.uploadImage,
  uploadSlideImage.single('file'),
  ThemeConfigRoutes.uploadImage,
);

// Update theme config
themeConfigRouter.put(
  Paths.ThemeConfig.updateImagesText,
  ThemeConfigRoutes.updateImagesText
);

// Update theme config
themeConfigRouter.put(
  Paths.ThemeConfig.updateHelpTour,
  ThemeConfigRoutes.updateHelpTour
);

// Delete Image 
themeConfigRouter.delete(
  Paths.ThemeConfig.deleteImage,
  ThemeConfigRoutes.deleteFile
);

// Add ThemeConfigRouter
apiRouter.use(Paths.ThemeConfig.Base, authMw, themeConfigRouter);

// **** Setup VitalRouter **** //

const vitalRouter = Router();

// Get all patient vitals
vitalRouter.get(
  Paths.PatientVital.Get,
  VitalRoutes.getAll,
);

// Update one patient vital enabled status
vitalRouter.put(
  Paths.PatientVital.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  VitalRoutes.updateIsEnabled,
);

// Update one patient vital mandatory status
vitalRouter.put(
  Paths.PatientVital.updateIsMandatory,
  validate(['id', 'number', 'params'],['is_mandatory', 'boolean', 'body']),
  VitalRoutes.updateIsMandatory,
);

// Update one patient vital name
vitalRouter.put(
  Paths.PatientVital.updateVitalName,
  validate(['id', 'number', 'params'],['lang', 'object', 'body']),
  VitalRoutes.updateVitalName,
);

// Add PatientVitalRouter
apiRouter.use(Paths.PatientVital.Base, authMw, vitalRouter);

// **** Setup DiagnosticsRouter **** //

const diagnosticsRouter = Router();

// Get all patient vitals
diagnosticsRouter.get(
  Paths.PatientDiagnostics.Get,
  DiagnosticRoutes.getAll,
);

// Update one patient vital enabled status
diagnosticsRouter.put(
  Paths.PatientDiagnostics.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  DiagnosticRoutes.updateIsEnabled,
);

// Update one patient vital mandatory status
diagnosticsRouter.put(
  Paths.PatientDiagnostics.updateIsMandatory,
  validate(['id', 'number', 'params'],['is_mandatory', 'boolean', 'body']),
  DiagnosticRoutes.updateIsMandatory,
);

// Add PatientDiagnosticsRouter
apiRouter.use(Paths.PatientDiagnostics.Base, authMw, diagnosticsRouter);

// **** Setup WebrtcRouter **** //

const webrtcRouter = Router();

// Get all webrtcs
webrtcRouter.get(
  Paths.Webrtc.Get,
  WebrtcRoutes.getAll,
);

// Update webrtc config status
webrtcRouter.put(
  Paths.Webrtc.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  WebrtcRoutes.updateIsEnabled,
);

// Add WebrtcRouter
apiRouter.use(Paths.Webrtc.Base, authMw, webrtcRouter);


// **** Setup FeatureRouter **** //

const featureRouter = Router();

// Get all features
featureRouter.get(
  Paths.Features.Get,
  FeaturesRoutes.getAll,
);

// Get features by name
featureRouter.get(
  Paths.Features.GetByKey,
  validate(['key', 'string', 'params']),
  FeaturesRoutes.getByKey,
);

// Update feature config status
featureRouter.put(
  Paths.Features.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  FeaturesRoutes.updateIsEnabled,
);

// Add FeatureRouter
apiRouter.use(Paths.Features.Base, authMw, featureRouter);

// **** Setup PatientVisitSummaryRouter **** //

const pvsRouter = Router();

// Get all patient visit summary sections
pvsRouter.get(
  Paths.PatientVisitSummary.Get,
  PatientVisitSummaryRoutes.getAll,
);

// Update one specialization status
pvsRouter.put(
  Paths.PatientVisitSummary.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  PatientVisitSummaryRoutes.updateIsEnabled,
);

// Add PatientVisitSummaryRouter
apiRouter.use(Paths.PatientVisitSummary.Base, authMw, pvsRouter);


// **** Setup PatientDetailsRouter **** //

const patientDetailsRouter = Router();

// Get all patient details
patientDetailsRouter.get(
  Paths.PatientDetails.Get,
  PatientDetailsRoutes.getAll,
);

// Update one patient detail status
patientDetailsRouter.put(
  Paths.PatientDetails.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  PatientVisitSummaryRoutes.updateIsEnabled,
);

// Add PatientDetailsRouter
apiRouter.use(Paths.PatientDetails.Base, authMw, patientDetailsRouter);


// **** Setup SpecializationRouter **** //

const siderbarMenuRouter = Router();

// Get all sidebar menus
siderbarMenuRouter.get(
  Paths.SidebarMenus.Get,
  SidebarMenuRoutes.getAll,
);

// Update one sidebar menus status
siderbarMenuRouter.put(
  Paths.SidebarMenus.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  SidebarMenuRoutes.updateIsEnabled,
);
// Add SiderbarMenuRouter
apiRouter.use(Paths.SidebarMenus.Base, authMw, siderbarMenuRouter);


// **** Setup PatientVisitSectionsRouter **** //

const patientVisitSectionsRouter = Router();

// Get all patient visit sections
patientVisitSectionsRouter.get(
  Paths.PatientVisitSections.Get,
  PatientVisitSectionsRoutes.getAll,
);

// Update one patient visit sections status
patientVisitSectionsRouter.put(
  Paths.PatientVisitSections.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  PatientVisitSectionsRoutes.updateIsEnabled,
);

// Update one patient visit sections name
patientVisitSectionsRouter.put(
  Paths.PatientVisitSections.UpdateName,
  validate(['id', 'number', 'params'],['lang', 'object', 'body']),
  PatientVisitSectionsRoutes.updateName,
);

// Update one patient visit sections name
patientVisitSectionsRouter.put(
  Paths.PatientVisitSections.UpdateOrder,
  validate(['order', 'object', 'body']),
  PatientVisitSectionsRoutes.updateOrder,
);

// Update one patient visit sections status
patientVisitSectionsRouter.put(
  Paths.PatientVisitSections.UpdateSubSectionIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body'], ['sub_section', 'string', 'body']),
  PatientVisitSectionsRoutes.updateSubSectionIsEnabled,
);

/** Roster Questionnaire */
const rosterQuestionnaire = Router();

// Get all sidebar menus
rosterQuestionnaire.get(
  Paths.RosterQuestionnaire.Get,
  RoasterQuestionnaireRoutes.getAll,
);

// Update one sidebar menus status
rosterQuestionnaire.put(
  Paths.SidebarMenus.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  RoasterQuestionnaireRoutes.updateIsEnabled
)
rosterQuestionnaire.get(
  Paths.RosterQuestionnaire.GetByKey,
  RoasterQuestionnaireRoutes.GetByKey,
);

// Update one patient reg field validations
patientRegistrationRouter.put(
  Paths.PatientResgistration.UpdateValidations,
  validate(['id', 'number', 'params'],['validations', 'object', 'body']),
  PatientRegistrationRoutes.updateValidations,
);

apiRouter.use(Paths.RosterQuestionnaire.Base, authMw, rosterQuestionnaire);


// Add SiderbarMenuRouter
apiRouter.use(Paths.PatientVisitSections.Base, authMw, patientVisitSectionsRouter);


// **** Setup DropdownRouter **** //

const DropdownRouter = Router();

// Get all Dropdowns
DropdownRouter.get(
  Paths.Dropdown.Get,
  DropdownRoutes.getAll,
);

// Update Dropdowns config status
DropdownRouter.put(
  Paths.Dropdown.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  DropdownRoutes.updateIsEnabled,
);

// Add DropdownRouter
apiRouter.use(Paths.Dropdown.Base, authMw, DropdownRouter);


// **** Setup AILLMRouter **** //

const aiLlm = Router();

// Get all AILLM menus
aiLlm.get(
  Paths.AILLM.Get,
  AILLMRoutes.getAll,
);

// Update one AILLM menus status
aiLlm.put(
  Paths.SidebarMenus.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  AILLMRoutes.updateIsEnabled
)

// get one AILLM by key
aiLlm.get(
  Paths.AILLM.GetByKey,
  AILLMRoutes.GetByKey,
);

// Add AILLMRouter
apiRouter.use(Paths.AILLM.Base, authMw, aiLlm);


// **** Setup AILLMRecording Router **** //

const aiLlmRecording = Router();

// Get all AILLMRecording menus
aiLlmRecording.get(
  Paths.AILLM.Get,
  AILLMRecordingRoutes.getAll,
);

// Update one AILLMRecording menus status
aiLlmRecording.put(
  Paths.SidebarMenus.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  AILLMRecordingRoutes.updateIsEnabled
)


// get one AILLMRecording by key
aiLlmRecording.get(
  Paths.AILLM.GetByKey,
  AILLMRecordingRoutes.GetByKey,
);

// Add AILLMRecording Router
apiRouter.use(Paths.AILLMRecording.Base, authMw, aiLlmRecording);

const aiLlmVoiceTranscript = Router();

aiLlmVoiceTranscript.get(
  Paths.AILLMVoiceTranscript.Get,
  AILLMVoiceTranscriptRoutes.getAll,
);

aiLlmVoiceTranscript.put(
  Paths.AILLMVoiceTranscript.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  AILLMVoiceTranscriptRoutes.updateIsEnabled
);

aiLlmVoiceTranscript.get(
  Paths.AILLMVoiceTranscript.GetByKey,
  AILLMVoiceTranscriptRoutes.GetByKey,
);

apiRouter.use(Paths.AILLMVoiceTranscript.Base, authMw, aiLlmVoiceTranscript);

// **** Setup homeScreenSectionsRouter **** //

const homeScreenSectionsRouter = Router();

// Get all home screen sections
homeScreenSectionsRouter.get(
  Paths.HomeScreen.Get,
  HomeScreenRoutes.getAll,
);

// Update one home screen sections status
homeScreenSectionsRouter.put(
  Paths.HomeScreen.UpdateIsEnabled,
  validate(['id', 'number', 'params'],['is_enabled', 'boolean', 'body']),
  HomeScreenRoutes.updateIsEnabled,
);

// Update one home screen sections name
homeScreenSectionsRouter.put(
  Paths.HomeScreen.updateHomeScreenName,
  validate(['id', 'number', 'params'],['lang', 'object', 'body']),
  HomeScreenRoutes.updateHomeScreenName,
);

// Add HomeScreenRouter
apiRouter.use(Paths.HomeScreen.Base, authMw, homeScreenSectionsRouter);

// **** Setup PrescriptionNotesRouter **** //

const prescriptionNotesRouter = Router();

// Get all specialty prescription notes
prescriptionNotesRouter.get(
  Paths.PrescriptionNotes.Get,
  PrescriptionNotesRoutes.getAll,
);

// Add a specialty with its notes
prescriptionNotesRouter.post(
  Paths.PrescriptionNotes.Create,
  validate(['specialty', 'string', 'body'], ['notes', 'object', 'body']),
  PrescriptionNotesRoutes.create,
);

// Toggle is_enabled for a specialty
prescriptionNotesRouter.put(
  Paths.PrescriptionNotes.UpdateIsEnabled,
  validate(['id', 'number', 'params'], ['is_enabled', 'boolean', 'body']),
  PrescriptionNotesRoutes.updateIsEnabled,
);

// Update notes array for a specialty
prescriptionNotesRouter.put(
  Paths.PrescriptionNotes.UpdateNotes,
  validate(['id', 'number', 'params'], ['notes', 'object', 'body']),
  PrescriptionNotesRoutes.updateNotes,
);

// Add PrescriptionNotesRouter
apiRouter.use(Paths.PrescriptionNotes.Base, authMw, prescriptionNotesRouter);

// **** Export default **** //

export default apiRouter;
