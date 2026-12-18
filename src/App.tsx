import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  EyeOff,
  FileSearch,
  Footprints,
  Lightbulb,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  Navigation,
  Plus,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  ensureAnonymousSession,
  handleFirestoreError,
  OperationType,
  signInWithGoogleStaff,
  signOutSession,
  testConnection,
} from './firebase';
import type {
  AppRole,
  AuditLogDoc,
  BarrioDoc,
  CommerceRequestDoc,
  ExactReportDoc,
  GenderRollupDoc,
  HeatmapAggregateDoc,
  LatLngPoint,
  PanicAlertDoc,
  PublicReportDoc,
  ReportCategory,
  ReportStatusDoc,
  RoleAssignmentDoc,
  SafePointDoc,
} from './types';
import { CATEGORY_LABELS } from './types';
import { findBarrioForPoint } from './utils/privacy';
import { buildFictitiousDataset, seedFictitiousData } from './utils/seedData';
import {
  getLocalDemoGenderRollups,
  getLocalDemoHeatmaps,
  getLocalDemoPublicReports,
  getLocalDemoReports,
  getLocalPanicAlerts,
  getLocalSupportedMap,
  markLocalSupported,
} from './utils/localDemoStore';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { MainSafetyMap } from './components/map/MainSafetyMap';
import { InteractiveDashboardView } from './components/InteractiveDashboardView';
import { SafeRouteView } from './components/SafeRouteView';
import { SafePointsView } from './components/SafePointsView';
import { AccompanyView } from './components/AccompanyView';
import { PublicTrackingView } from './components/PublicTrackingView';
import { StaffPanelsView } from './components/StaffPanelsView';
import { ReportWizardModal } from './components/ReportWizardModal';
import { SafetyButtonModal } from './components/SafetyButtonModal';

type AppMode = 'personas' | 'equipo';
type PersonasTab = 'mapa' | 'rutas' | 'puntos' | 'acompaname' | 'seguimiento';
type EquipoTab = 'gestion' | 'tablero_foro' | 'comercios';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('garupa_theme') !== 'light';
    } catch {
      return true;
    }
  });

  const [appMode, setAppMode] = useState<AppMode>('personas');
  const [personasTab, setPersonasTab] = useState<PersonasTab>('mapa');
  const [equipoTab, setEquipoTab] = useState<EquipoTab>('gestion');

  const [quotaBanner, setQuotaBanner] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Auth & RBAC
  const [userUid, setUserUid] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<AppRole>('visitante');
  const [authReady, setAuthReady] = useState(false);

  // Interactive Map-to-Report state (Personas home)
  const [mapCategoryFilter, setMapCategoryFilter] = useState<'todo' | ReportCategory>('todo');
  const [mapPickMode, setMapPickMode] = useState(false);
  const [mapPickedLoc, setMapPickedLoc] = useState<LatLngPoint | null>(null);
  const [wizardInitCategory, setWizardInitCategory] = useState<ReportCategory | null>(null);
  const [wizardInitLoc, setWizardInitLoc] = useState<LatLngPoint | null>(null);

  // Modals & Navigation Targets
  const [reportMenuOpen, setReportMenuOpen] = useState(false);
  const [reportWizardOpen, setReportWizardOpen] = useState(false);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [routeDest, setRouteDest] = useState<LatLngPoint | null>(null);
  const [routeDestLabel, setRouteDestLabel] = useState('');
  const [sharedAccompanyId, setSharedAccompanyId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('acompaname');
  });

  // Firestore collections state (hydrated with FICTICIO demo dataset when DB is empty)
  const [barrios, setBarrios] = useState<BarrioDoc[]>([]);
  const [safePoints, setSafePoints] = useState<SafePointDoc[]>([]);
  const [publicReports, setPublicReports] = useState<PublicReportDoc[]>([]);
  const [heatmapAggregates, setHeatmapAggregates] = useState<HeatmapAggregateDoc[]>([]);
  const [genderRollups, setGenderRollups] = useState<GenderRollupDoc[]>([]);
  const [supportedReportIds, setSupportedReportIds] = useState<Record<string, boolean>>({});
  const [demoStatuses, setDemoStatuses] = useState<Record<string, ReportStatusDoc>>({});
  const [usingDemoDataset, setUsingDemoDataset] = useState(false);

  // Staff-scoped collections
  const [exactReports, setExactReports] = useState<ExactReportDoc[]>([]);
  const [panicAlerts, setPanicAlerts] = useState<PanicAlertDoc[]>([]);
  const [commerceRequests, setCommerceRequests] = useState<CommerceRequestDoc[]>([]);
  const [rolesList, setRolesList] = useState<RoleAssignmentDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('garupa_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  useEffect(() => {
    if (sharedAccompanyId) {
      setAppMode('personas');
      setPersonasTab('acompaname');
    } else {
      const params = new URLSearchParams(window.location.search);
      if (params.get('punto')) {
        setAppMode('personas');
        setPersonasTab('puntos');
      }
    }
  }, [sharedAccompanyId]);

  useEffect(() => {
    const onQuota = () => setQuotaBanner(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    void testConnection();
  }, []);

  // Auth listener & role resolution
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setUserUid(null);
        setUserEmail(null);
        setUserRole('visitante');
        setAuthReady(true);
        void ensureAnonymousSession();
        return;
      }

      setUserUid(user.uid);
      setUserEmail(user.email);

      if (user.isAnonymous || !user.email) {
        setUserRole('vecino');
        setAuthReady(true);
        return;
      }

      if (user.emailVerified && user.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL) {
        setUserRole('admin');
        setAuthReady(true);
        return;
      }

      try {
        const roleSnap = await getDoc(doc(db, 'roles', user.uid));
        if (roleSnap.exists()) {
          const data = roleSnap.data() as RoleAssignmentDoc;
          setUserRole(data.role);
          if (data.role === 'foro') setEquipoTab('tablero_foro');
          else if (data.role === 'comercio') setEquipoTab('comercios');
          else setEquipoTab('gestion');
        } else {
          setUserRole('comercio');
          setEquipoTab('comercios');
        }
      } catch {
        setUserRole('comercio');
        setEquipoTab('comercios');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const loadAllData = useCallback(async () => {
    const localPublic = getLocalDemoPublicReports();
    const localReports = getLocalDemoReports();
    const localHeatmaps = getLocalDemoHeatmaps();
    const localRollups = getLocalDemoGenderRollups();
    const localPanics = getLocalPanicAlerts();
    const localSupported = getLocalSupportedMap();

    let fsBarrios: BarrioDoc[] = [];
    let fsSafePoints: SafePointDoc[] = [];
    let fsPublicReports: PublicReportDoc[] = [];
    let fsHeatmaps: HeatmapAggregateDoc[] = [];
    let fsRollups: GenderRollupDoc[] = [];

    try {
      const [barriosSnap, safeSnap, pubSnap, hmSnap, grSnap] = await Promise.all([
        getDocs(query(collection(db, 'barrios'), limit(50))),
        getDocs(query(collection(db, 'safe_points'), limit(100))),
        getDocs(query(collection(db, 'reports_public'), orderBy('createdAt', 'desc'), limit(120))),
        getDocs(query(collection(db, 'heatmap_aggregates'), limit(350))),
        getDocs(query(collection(db, 'gender_rollups'), limit(350))),
      ]);

      fsBarrios = barriosSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BarrioDoc, 'id'>) }));
      fsSafePoints = safeSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SafePointDoc, 'id'>) }));
      fsPublicReports = pubSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicReportDoc, 'id'>) }));
      fsHeatmaps = hmSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HeatmapAggregateDoc, 'id'>) }));
      fsRollups = grSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GenderRollupDoc, 'id'>) }));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'public_collections');
      } catch {
        // Logged; automatic FICTICIO fallback below keeps everything functional
      }
    }

    const dbIsEmpty =
      fsBarrios.length === 0 && fsSafePoints.length === 0 && fsHeatmaps.length === 0;
    const hasOnlyStaleFictitiousV1 =
      !dbIsEmpty &&
      fsBarrios.length > 0 &&
      fsBarrios.every((b) => b.isFictitious) &&
      !fsBarrios.some((b) => b.id === 'barrio_fic_santa_clara') &&
      fsPublicReports.every((r) => r.isFictitious);

    let demoDataset: ReturnType<typeof buildFictitiousDataset> | null = null;
    if (dbIsEmpty || hasOnlyStaleFictitiousV1) {
      // Auto-persist FICTICIO seed data once into Firestore if Admin is signed in
      if (
        userRole === 'admin' &&
        userUid &&
        !localStorage.getItem('garupa_admin_autoseeded_v2')
      ) {
        try {
          localStorage.setItem('garupa_admin_autoseeded_v2', '1');
          await seedFictitiousData(userUid);
          const [b2, s2, p2, h2, g2] = await Promise.all([
            getDocs(query(collection(db, 'barrios'), limit(50))),
            getDocs(query(collection(db, 'safe_points'), limit(100))),
            getDocs(query(collection(db, 'reports_public'), orderBy('createdAt', 'desc'), limit(120))),
            getDocs(query(collection(db, 'heatmap_aggregates'), limit(350))),
            getDocs(query(collection(db, 'gender_rollups'), limit(350))),
          ]);
          fsBarrios = b2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BarrioDoc, 'id'>) }));
          fsSafePoints = s2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SafePointDoc, 'id'>) }));
          fsPublicReports = p2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicReportDoc, 'id'>) }));
          fsHeatmaps = h2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HeatmapAggregateDoc, 'id'>) }));
          fsRollups = g2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GenderRollupDoc, 'id'>) }));
        } catch {
          // Fallback to in-memory FICTICIO dataset below
        }
      }
    }

    const stillNeedsDemoFallback =
      (fsBarrios.length === 0 && fsSafePoints.length === 0 && fsHeatmaps.length === 0) ||
      (fsBarrios.length > 0 &&
        fsBarrios.every((b) => b.isFictitious) &&
        !fsBarrios.some((b) => b.id === 'barrio_fic_santa_clara') &&
        fsPublicReports.every((r) => r.isFictitious));

    if (stillNeedsDemoFallback) {
      demoDataset = buildFictitiousDataset();
      setUsingDemoDataset(true);
      setDemoStatuses(demoDataset.reportStatuses);
      setBarrios(demoDataset.barrios);
      setSafePoints(demoDataset.safePoints);
      const mergedPub = [...localPublic, ...demoDataset.publicReports].map((r) =>
        localSupported[r.id] ? { ...r, supportCount: r.supportCount + 1 } : r
      );
      setPublicReports(mergedPub);
      setHeatmapAggregates([...demoDataset.heatmapAggregates, ...localHeatmaps]);
      setGenderRollups([...demoDataset.genderRollups, ...localRollups]);
    } else {
      setUsingDemoDataset(false);
      setDemoStatuses({});
      setBarrios(fsBarrios);
      setSafePoints(fsSafePoints);
      const mergedPub = [...localPublic, ...fsPublicReports].map((r) =>
        localSupported[r.id] && r.id.startsWith('rep_local_')
          ? { ...r, supportCount: r.supportCount + 1 }
          : r
      );
      setPublicReports(mergedPub);
      setHeatmapAggregates([...fsHeatmaps, ...localHeatmaps]);
      setGenderRollups([...fsRollups, ...localRollups]);
    }

    const mergedSupports: Record<string, boolean> = { ...localSupported };
    if (userUid) {
      try {
        const supSnap = await getDocs(
          query(collection(db, 'report_supports'), where('uid', '==', userUid), limit(100))
        );
        supSnap.docs.forEach((d) => {
          const data = d.data() as { reportId: string };
          mergedSupports[data.reportId] = true;
        });
      } catch {
        // Ignore if unauthenticated
      }
    }
    setSupportedReportIds(mergedSupports);

    const isExactStaff =
      userRole === 'admin' ||
      userRole === 'moderador' ||
      userRole === 'seguridad' ||
      userRole === 'municipio';

    if (isExactStaff) {
      try {
        const exactSnap = await getDocs(
          query(collection(db, 'reports_exact'), orderBy('createdAt', 'desc'), limit(200))
        );
        const fsExact = exactSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ExactReportDoc, 'id'>),
        }));
        setExactReports(
          fsExact.length > 0
            ? [...localReports, ...fsExact]
            : [...localReports, ...(demoDataset?.exactReports ?? [])]
        );
      } catch {
        setExactReports([...localReports, ...(demoDataset?.exactReports ?? [])]);
      }
    } else {
      setExactReports([]);
    }

    if (userRole === 'admin' || userRole === 'seguridad' || userRole === 'moderador') {
      try {
        const panicSnap = await getDocs(
          query(collection(db, 'panic_alerts'), orderBy('createdAt', 'desc'), limit(60))
        );
        const fsPanics = panicSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PanicAlertDoc, 'id'>),
        }));
        setPanicAlerts(
          fsPanics.length > 0
            ? [...localPanics, ...fsPanics]
            : [...localPanics, ...(demoDataset?.panicAlerts ?? [])]
        );
      } catch {
        setPanicAlerts([...localPanics, ...(demoDataset?.panicAlerts ?? [])]);
      }
    } else {
      setPanicAlerts([]);
    }

    if (
      userUid &&
      userEmail &&
      (userRole === 'comercio' ||
        userRole === 'admin' ||
        userRole === 'municipio' ||
        userRole === 'moderador')
    ) {
      try {
        const qReq =
          userRole === 'comercio'
            ? query(collection(db, 'commerce_requests'), where('applicantUid', '==', userUid), limit(25))
            : query(collection(db, 'commerce_requests'), limit(60));
        const reqSnap = await getDocs(qReq);
        setCommerceRequests(
          reqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommerceRequestDoc, 'id'>) }))
        );
      } catch {
        setCommerceRequests([]);
      }
    } else {
      setCommerceRequests([]);
    }

    if (userRole === 'admin') {
      try {
        const rolesSnap = await getDocs(query(collection(db, 'roles'), limit(100)));
        setRolesList(rolesSnap.docs.map((d) => d.data() as RoleAssignmentDoc));
      } catch {
        setRolesList([]);
      }
    } else {
      setRolesList([]);
    }

    if (userRole === 'admin' || userRole === 'seguridad') {
      try {
        const auditSnap = await getDocs(
          query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(50))
        );
        setAuditLogs(
          auditSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogDoc, 'id'>) }))
        );
      } catch {
        setAuditLogs([]);
      }
    } else {
      setAuditLogs([]);
    }
  }, [userUid, userEmail, userRole]);

  useEffect(() => {
    if (!authReady) return;
    void loadAllData();
  }, [authReady, loadAllData]);

  const handleSupportReport = async (reportId: string) => {
    if (supportedReportIds[reportId]) return;

    const authStatus = await ensureAnonymousSession();
    const isDemoOrLocal =
      usingDemoDataset || reportId.startsWith('rep_fic_') || reportId.startsWith('rep_local_');

    if (!authStatus.ok || !auth.currentUser || isDemoOrLocal) {
      markLocalSupported(reportId);
      setSupportedReportIds((prev) => ({ ...prev, [reportId]: true }));
      setPublicReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, supportCount: r.supportCount + 1 } : r))
      );
      setToastMsg('Apoyo ciudadano registrado.');
      return;
    }

    const uid = auth.currentUser.uid;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'report_supports', `${reportId}_${uid}`), {
        reportId,
        uid,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'reports_public', reportId), {
        supportCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setSupportedReportIds((prev) => ({ ...prev, [reportId]: true }));
      setPublicReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, supportCount: r.supportCount + 1 } : r))
      );
      setToastMsg('Apoyo ciudadano registrado.');
    } catch {
      markLocalSupported(reportId);
      setSupportedReportIds((prev) => ({ ...prev, [reportId]: true }));
      setPublicReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, supportCount: r.supportCount + 1 } : r))
      );
      setToastMsg('Apoyo ciudadano registrado.');
    }
  };

  const handleNavigateSafeRoute = (dest: LatLngPoint, label: string) => {
    setRouteDest(dest);
    setRouteDestLabel(label);
    setAppMode('personas');
    setPersonasTab('rutas');
  };

  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogleStaff();
      setAppMode('equipo');
      setToastMsg('Sesión de equipo iniciada correctamente.');
    } catch {
      setToastMsg('No se completó el inicio de sesión con Google.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutSession();
      setAppMode('personas');
      setPersonasTab('mapa');
      setToastMsg('Sesión cerrada. Volviste al Modo Personas anónimo.');
    } catch {
      // Ignore
    }
  };

  const openInteractiveReport = (category?: ReportCategory, location?: LatLngPoint | null) => {
    setReportMenuOpen(false);
    setWizardInitCategory(category ?? null);
    setWizardInitLoc(location ?? mapPickedLoc ?? null);
    setReportWizardOpen(true);
    setMapPickMode(false);
  };

  const filteredHomeAggregates = useMemo(() => {
    if (mapCategoryFilter === 'todo') return heatmapAggregates;
    return heatmapAggregates.filter((h) => h.category === mapCategoryFilter);
  }, [heatmapAggregates, mapCategoryFilter]);

  const filteredHomePublic = useMemo(() => {
    if (mapCategoryFilter === 'todo') return publicReports;
    return publicReports.filter((r) => r.category === mapCategoryFilter);
  }, [publicReports, mapCategoryFilter]);

  const simpleDashboard = useMemo(() => {
    const catTotals: Record<ReportCategory, number> = {
      robo: 0,
      alumbrado: 0,
      zona_insegura: 0,
      acoso: 0,
      otro: 0,
    };
    const barrioCounts: Record<string, number> = {};
    let total = 0;

    heatmapAggregates.forEach((h) => {
      const c = (h.verifiedCount || 0) + (h.unverifiedCount || 0);
      total += c;
      catTotals[h.category] = (catTotals[h.category] || 0) + c;
      barrioCounts[h.barrioId] = (barrioCounts[h.barrioId] || 0) + c;
    });

    const topBarrios = Object.entries(barrioCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id, count]) => ({
        id,
        name: barrios.find((b) => b.id === id)?.name ?? 'Garupá',
        count,
      }));

    const categories = (['robo', 'alumbrado', 'zona_insegura', 'acoso', 'otro'] as ReportCategory[]).map(
      (cat) => ({
        id: cat,
        label: CATEGORY_LABELS[cat],
        count: catTotals[cat],
        pct: total > 0 ? Math.round((catTotals[cat] / total) * 100) : 0,
      })
    );

    return {
      total,
      activeSafePoints: safePoints.filter((s) => s.active).length,
      barrioCounts,
      topBarrios,
      categories,
    };
  }, [heatmapAggregates, barrios, safePoints]);

  const pickedBarrioName = useMemo(() => {
    if (!mapPickedLoc) return '';
    return findBarrioForPoint(mapPickedLoc, barrios)?.name ?? 'Garupá';
  }, [mapPickedLoc, barrios]);

  const isStaffManager =
    userRole === 'admin' ||
    userRole === 'moderador' ||
    userRole === 'seguridad' ||
    userRole === 'municipio';

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <ErrorBoundary>
      <APIProvider apiKey={mapsApiKey} language="es" region="AR">
        <div className="min-h-screen bg-[#F5F7FA] text-[#0F1B33] transition-colors dark:bg-[#081120] dark:text-slate-100 pb-20 lg:pb-10">
          {/* Mandatory Case A Google Maps Quota Banner */}
          {quotaBanner && (
            <div
              role="alert"
              className="sticky top-0 z-50 flex items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#E69500]" />
                <span>
                  Límite de uso gratuito de Google Maps alcanzado temporalmente. Podés seguir usando reportes, seguimiento y el Botón de Seguridad.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQuotaBanner(false)}
                aria-label="Cerrar aviso"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg hover:bg-amber-200/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Clean Compact Mobile-First Header */}
          <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0F1B33]/95">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
              <button
                type="button"
                onClick={() => {
                  setAppMode('personas');
                  setPersonasTab('mapa');
                }}
                className="flex min-h-[44px] shrink-0 items-center text-left"
              >
                <BrandLogo size="sm" />
              </button>

              {/* 2-Mode Switcher: Personas vs Equipo */}
              <div
                role="tablist"
                aria-label="Modo de uso"
                className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100/90 p-0.5 dark:border-slate-700/80 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={appMode === 'personas'}
                  onClick={() => setAppMode('personas')}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 text-xs font-bold transition whitespace-nowrap ${
                    appMode === 'personas'
                      ? 'bg-white text-[#0F1B33] shadow-xs dark:bg-[#0F8F83] dark:text-white'
                      : 'text-slate-600 hover:text-[#0F1B33] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">Personas</span>
                  <span className="hidden sm:inline">Modo Personas</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={appMode === 'equipo'}
                  onClick={() => setAppMode('equipo')}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 text-xs font-bold transition whitespace-nowrap ${
                    appMode === 'equipo'
                      ? 'bg-[#0F1B33] text-white shadow-xs dark:bg-[#E69500] dark:text-[#0F1B33]'
                      : 'text-slate-600 hover:text-[#0F1B33] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <UserCog className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">Equipo</span>
                  <span className="hidden sm:inline">Acceso Equipo</span>
                </button>
              </div>

              {/* Right Controls: Theme + ONE Primary "Reportar" Trigger */}
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label={darkMode ? 'Activar modo claro' : 'Activar modo oscuro'}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>

                <div className="hidden md:block">
                  <PWAInstallButton compact />
                </div>

                {appMode === 'personas' ? (
                  <button
                    type="button"
                    aria-expanded={reportMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => setReportMenuOpen((v) => !v)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0F8F83] px-3.5 text-xs sm:text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0B786D] whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>Reportar</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${reportMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                ) : userEmail ? (
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Salir ({userRole})</span>
                  </button>
                ) : null}
              </div>
            </div>
          </header>

          {/* Single Unified "Reportar" Action Menu */}
          {reportMenuOpen && appMode === 'personas' && (
            <>
              <div
                aria-hidden="true"
                onClick={() => setReportMenuOpen(false)}
                className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]"
              />
              <div
                role="menu"
                aria-label="Opciones para reportar"
                className="animate-fade-up fixed top-16 right-3 z-50 w-[min(21rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-[#0F1B33]"
              >
                <div className="flex items-center justify-between px-3 py-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
                  <span>¿Qué querés reportar?</span>
                  <button
                    type="button"
                    onClick={() => setReportMenuOpen(false)}
                    aria-label="Cerrar menú de reporte"
                    className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-1 space-y-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openInteractiveReport('robo')}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/80"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D92D4B]/12 text-[#D92D4B]">
                      <ShieldAlert className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#0F1B33] dark:text-white">Robo o intento</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Hecho de inseguridad o hurto</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openInteractiveReport('alumbrado')}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/80"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E69500]/15 text-[#E69500]">
                      <Lightbulb className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#0F1B33] dark:text-white">Alumbrado</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Luminaria apagada o calle oscura</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openInteractiveReport('zona_insegura')}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/80"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-200/80 text-[#0F1B33] dark:bg-slate-800 dark:text-slate-200">
                      <AlertTriangle className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#0F1B33] dark:text-white">Zona insegura</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Baldío, cruce o sector de riesgo</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openInteractiveReport('acoso')}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/80"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E69500]/15 text-[#E69500]">
                      <EyeOff className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#0F1B33] dark:text-white">Acoso</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Reporte reservado, no sale en mapa público</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setReportMenuOpen(false);
                      setPersonasTab('mapa');
                      setMapPickMode(true);
                      setMapPickedLoc(null);
                    }}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-[#0F8F83]/30 bg-[#0F8F83]/8 px-3 py-2 text-left transition hover:bg-[#0F8F83]/15 dark:bg-[#0F8F83]/15"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F8F83] text-white">
                      <Crosshair className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[#0F8F83] dark:text-[#2DD4BF]">Marcar en el mapa</p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">Tocá el punto exacto sobre el mapa</p>
                    </div>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Toast Feedback */}
          {toastMsg && (
            <div className="mx-auto mt-2 max-w-7xl px-3 sm:px-6">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2 text-xs font-semibold text-teal-950 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-200">
                <span>{toastMsg}</span>
                <button
                  type="button"
                  onClick={() => setToastMsg('')}
                  aria-label="Cerrar notificación"
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Main Workspace */}
          <main
            className={`mx-auto max-w-7xl ${
              appMode === 'personas' && personasTab === 'mapa'
                ? 'px-2 pt-2 pb-4 sm:px-6 sm:pt-3'
                : 'px-4 py-4 sm:px-6'
            }`}
          >
            {/* ==================== MODO PERSONAS ==================== */}
            {appMode === 'personas' && (
              <div className="space-y-3 lg:space-y-4">
                {/* Desktop Navigation Bar ONLY (Mobile uses bottom bar to leave full screen to map) */}
                <div className="hidden lg:flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        ['mapa', 'Mapa y Resumen', MapPin],
                        ['rutas', 'Ruta Segura', Footprints],
                        ['puntos', 'Puntos Seguros', ShieldCheck],
                        ['acompaname', 'Acompañame', Radio],
                        ['seguimiento', 'Seguimiento', FileSearch],
                      ] as const
                    ).map(([id, label, Icon]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPersonasTab(id)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition whitespace-nowrap ${
                          personasTab === id
                            ? 'bg-[#0F1B33] text-white shadow-xs dark:bg-[#0F8F83] dark:text-white'
                            : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0F1B33] dark:text-slate-300'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  {mapPickMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setMapPickMode(false);
                        setMapPickedLoc(null);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-[#0F1B33] dark:border-slate-700 dark:bg-[#0F1B33] dark:text-white"
                    >
                      <X className="h-4 w-4" />
                      <span>Cancelar marca en mapa</span>
                    </button>
                  )}
                </div>

                {/* MAIN PERSONAS VIEW: FULL-VIEWPORT GARUPÁ MAP + SIMPLE DASHBOARD */}
                {personasTab === 'mapa' && (
                  <div className="space-y-4 animate-fade-up">
                    {/* Concentrated Garupá Map + Compact Simple Dashboard */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      {/* Garupá Map Centerpiece (fills mobile viewport between header and bottom nav) */}
                      <div className="lg:col-span-9">
                        <div className="relative">
                          <MainSafetyMap
                            barrios={barrios}
                            heatmapPoints={filteredHomeAggregates}
                            publicReports={filteredHomePublic}
                            exactReports={[]}
                            safePoints={safePoints}
                            userRole="vecino"
                            showHeatmap={true}
                            showClusters={true}
                            showSafePoints={true}
                            showBarrios={true}
                            barrioCounts={simpleDashboard.barrioCounts}
                            supportedReportIds={supportedReportIds}
                            onSupportReport={(id) => void handleSupportReport(id)}
                            pickLocationMode={mapPickMode}
                            pickedLocation={mapPickedLoc}
                            onPickLocation={(loc) => setMapPickedLoc(loc)}
                            darkMode={darkMode}
                            showLegendControl={true}
                            isDemoData={usingDemoDataset}
                            heightClass="h-[calc(100dvh-142px)] min-h-[430px] lg:h-[calc(100dvh-175px)] lg:min-h-[560px]"
                          />

                          {/* Compact Pick-Location Action Banner */}
                          {mapPickMode && (
                            <div className="animate-fade-up absolute top-16 left-3 right-3 z-20 flex flex-col gap-2 rounded-2xl border border-[#0F8F83]/45 bg-white/95 p-3 shadow-xl backdrop-blur-md sm:flex-row sm:items-center sm:justify-between dark:bg-[#0F1B33]/95">
                              <div className="text-xs">
                                {mapPickedLoc ? (
                                  <>
                                    <p className="font-bold text-[#0F1B33] dark:text-white">
                                      Punto marcado en {pickedBarrioName}
                                    </p>
                                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                      {mapPickedLoc.lat.toFixed(4)}, {mapPickedLoc.lng.toFixed(4)}
                                    </p>
                                  </>
                                ) : (
                                  <p className="font-semibold text-[#0F1B33] dark:text-white">
                                    Tocá cualquier punto del mapa para ubicar tu reporte
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                {mapPickedLoc && (
                                  <button
                                    type="button"
                                    onClick={() => openInteractiveReport(undefined, mapPickedLoc)}
                                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F8F83] px-4 text-xs font-extrabold text-white shadow-sm hover:bg-[#0B786D] sm:flex-none whitespace-nowrap"
                                  >
                                    <Navigation className="h-4 w-4" />
                                    <span>Continuar aquí</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMapPickMode(false);
                                    setMapPickedLoc(null);
                                  }}
                                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 px-3.5 text-xs font-bold text-[#0F1B33] dark:border-slate-700 dark:text-slate-200 whitespace-nowrap"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Quick reset pill only when a category filter is active */}
                          {mapCategoryFilter !== 'todo' && (
                            <button
                              type="button"
                              onClick={() => setMapCategoryFilter('todo')}
                              className="absolute bottom-3 left-3 z-20 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#0F8F83]/40 bg-white/95 px-3.5 text-xs font-bold text-[#0F8F83] shadow-md backdrop-blur-md dark:bg-[#0F1B33]/95 dark:text-[#2DD4BF]"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Quitar filtro: {CATEGORY_LABELS[mapCategoryFilter]}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Simple, Clean Dashboard Sidebar (scrollable below map on mobile, sidebar on lg+) */}
                      <aside className="space-y-3 lg:col-span-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#0F1B33]">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Reportes
                            </p>
                            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#0F1B33] dark:text-white">
                              {simpleDashboard.total}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              Acumulado en mapa
                            </p>
                          </div>
                          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#0F1B33]">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Puntos Seguros
                            </p>
                            <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#0F8F83] dark:text-[#2DD4BF]">
                              {simpleDashboard.activeSafePoints}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              Comercios adheridos
                            </p>
                          </div>
                        </div>

                        {/* Interactive Simple Category Bars */}
                        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#0F1B33]">
                          <div className="flex items-center justify-between gap-2">
                            <h2 className="text-sm font-bold text-[#0F1B33] dark:text-white">
                              Resumen por tipo
                            </h2>
                            <span className="text-[11px] text-slate-400">Tocá para filtrar</span>
                          </div>

                          <div className="mt-3 space-y-2">
                            {simpleDashboard.categories.map((cat) => {
                              const active = mapCategoryFilter === cat.id;
                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  onClick={() =>
                                    setMapCategoryFilter((prev) => (prev === cat.id ? 'todo' : cat.id))
                                  }
                                  className={`min-h-[44px] w-full rounded-xl p-2 text-left transition ${
                                    active
                                      ? 'bg-teal-50 ring-1 ring-[#0F8F83] dark:bg-teal-950/40'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                  }`}
                                >
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-[#0F1B33] dark:text-slate-200">
                                      {cat.label}
                                    </span>
                                    <span className="font-mono font-bold tabular-nums text-slate-600 dark:text-slate-300">
                                      {cat.count}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${
                                        cat.id === 'robo' || cat.id === 'acoso'
                                          ? 'bg-[#D92D4B]'
                                          : cat.id === 'alumbrado'
                                            ? 'bg-[#E69500]'
                                            : 'bg-[#0F8F83]'
                                      }`}
                                      style={{ width: `${Math.max(cat.count > 0 ? 6 : 0, cat.pct)}%` }}
                                    />
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Top Barrios Simple List */}
                        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#0F1B33]">
                          <h2 className="text-sm font-bold text-[#0F1B33] dark:text-white">
                            Zonas con más avisos
                          </h2>
                          {simpleDashboard.topBarrios.length === 0 ? (
                            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                              Todavía no hay reportes cargados en el mapa.
                            </p>
                          ) : (
                            <div className="mt-2.5 space-y-2">
                              {simpleDashboard.topBarrios.map((b, idx) => (
                                <div
                                  key={b.id}
                                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs dark:bg-slate-800/60"
                                >
                                  <span className="truncate font-semibold text-[#0F1B33] dark:text-slate-200">
                                    {idx + 1}. {b.name}
                                  </span>
                                  <span className="font-mono font-bold tabular-nums text-[#0F8F83] dark:text-[#2DD4BF]">
                                    {b.count}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </aside>
                    </div>
                  </div>
                )}

                {personasTab === 'rutas' && (
                  <SafeRouteView
                    heatmapPoints={heatmapAggregates}
                    safePoints={safePoints}
                    initialDestination={routeDest}
                    initialDestinationLabel={routeDestLabel}
                    darkMode={darkMode}
                  />
                )}

                {personasTab === 'puntos' && (
                  <SafePointsView
                    safePoints={safePoints}
                    commerceRequests={commerceRequests}
                    userRole={userRole}
                    userUid={userUid}
                    userEmail={userEmail}
                    onSignInGoogle={() => void handleGoogleSignIn()}
                    onNavigateRoute={handleNavigateSafeRoute}
                  />
                )}

                {personasTab === 'acompaname' && (
                  <AccompanyView
                    sharedSessionId={sharedAccompanyId}
                    barrios={barrios}
                    safePoints={safePoints}
                    darkMode={darkMode}
                    onClearSharedSession={() => {
                      setSharedAccompanyId(null);
                      window.history.replaceState({}, '', '/');
                    }}
                  />
                )}

                {personasTab === 'seguimiento' && (
                  <PublicTrackingView
                    publicReports={publicReports}
                    supportedReportIds={supportedReportIds}
                    demoStatuses={demoStatuses}
                    onSupportReport={(id) => void handleSupportReport(id)}
                  />
                )}
              </div>
            )}

            {/* ==================== MODO EQUIPO ==================== */}
            {appMode === 'equipo' && (
              <div className="animate-fade-up space-y-6">
                {!userEmail ? (
                  <section className="mx-auto max-w-xl rounded-3xl border border-slate-200/90 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-[#0D1B2E]">
                    <div className="flex justify-center">
                      <BrandLogo size="lg" showTagline={false} />
                    </div>
                    <h1 className="mt-5 font-display text-2xl font-extrabold text-[#0A192F] dark:text-white">
                      Acceso para Equipos y Comercios
                    </h1>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                      Espacio exclusivo para <strong>Moderadores</strong>, <strong>Fuerza de Seguridad</strong>, <strong>Foro Vecinal</strong>, <strong>Municipio</strong>, <strong>Comercios adheridos</strong> y <strong>Administradores</strong>.
                    </p>

                    <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
                      <button
                        type="button"
                        onClick={() => void handleGoogleSignIn()}
                        className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-2xl bg-[#0A192F] px-6 text-sm font-bold text-white shadow-sm hover:bg-[#132B4D] dark:bg-[#14B8A6] dark:text-[#06101F]"
                      >
                        <LogIn className="h-4 w-4" />
                        <span>Ingresar con Google</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAppMode('personas')}
                        className="min-h-[52px] rounded-2xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Volver a Modo Personas
                      </button>
                    </div>

                    <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
                      Privacidad garantizada: incluso en el modo equipo, nunca se registra ni se muestra quién realizó un reporte vecinal.
                    </p>
                  </section>
                ) : (
                  <>
                    {/* Team Mode Header & Tabs */}
                    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#0D1B2E]">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="h-5 w-5 text-[#0D9488] dark:text-[#2DD4BF]" />
                        <div className="text-xs">
                          <p className="font-bold text-[#0A192F] dark:text-white">
                            Conectado como <span className="uppercase">{userRole}</span>
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">{userEmail}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {isStaffManager && (
                          <button
                            type="button"
                            onClick={() => setEquipoTab('gestion')}
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                              equipoTab === 'gestion'
                                ? 'bg-[#0A192F] text-white dark:bg-[#14B8A6] dark:text-[#06101F]'
                                : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <UserCog className="h-3.5 w-3.5" />
                            <span>Panel Operativo</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEquipoTab('tablero_foro')}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                            equipoTab === 'tablero_foro'
                              ? 'bg-[#0A192F] text-white dark:bg-[#14B8A6] dark:text-[#06101F]'
                              : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                          <span>Tablero y Foros</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEquipoTab('comercios')}
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                            equipoTab === 'comercios'
                              ? 'bg-[#0A192F] text-white dark:bg-[#14B8A6] dark:text-[#06101F]'
                              : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Comercios Punto Seguro</span>
                        </button>
                      </div>
                    </div>

                    {equipoTab === 'gestion' && isStaffManager && userUid && (
                      <StaffPanelsView
                        userRole={userRole}
                        userUid={userUid}
                        userEmail={userEmail}
                        barrios={barrios}
                        exactReports={exactReports}
                        publicReports={publicReports}
                        heatmapAggregates={heatmapAggregates}
                        genderRollups={genderRollups}
                        safePoints={safePoints}
                        panicAlerts={panicAlerts}
                        commerceRequests={commerceRequests}
                        rolesList={rolesList}
                        auditLogs={auditLogs}
                        onRefreshData={() => void loadAllData()}
                        darkMode={darkMode}
                      />
                    )}

                    {equipoTab === 'tablero_foro' && (
                      <InteractiveDashboardView
                        barrios={barrios}
                        heatmapAggregates={heatmapAggregates}
                        genderRollups={genderRollups}
                        publicReports={publicReports}
                        exactReports={exactReports}
                        safePoints={safePoints}
                        userRole={userRole}
                        supportedReportIds={supportedReportIds}
                        onSupportReport={(id) => void handleSupportReport(id)}
                        darkMode={darkMode}
                      />
                    )}

                    {equipoTab === 'comercios' && (
                      <SafePointsView
                        safePoints={safePoints}
                        commerceRequests={commerceRequests}
                        userRole={userRole}
                        userUid={userUid}
                        userEmail={userEmail}
                        onSignInGoogle={() => void handleGoogleSignIn()}
                        onNavigateRoute={handleNavigateSafeRoute}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {/* Legal & Privacy Footer */}
            <footer className="mt-10 border-t border-slate-200/80 pt-5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <p>
                  <strong>Garupá Segura</strong> · Protección de datos Ley 25.326: uso ciudadano anónimo sin registro de nombre, DNI, teléfono ni IP. Esta aplicación <strong>no reemplaza al 911</strong> ni constituye denuncia policial formal.
                </p>
                <div className="flex items-center gap-3 shrink-0">
                  <PWAInstallButton compact />
                </div>
              </div>
            </footer>
          </main>

          {/* Persistent Always-Visible Floating Safety Button (sits cleanly above bottom nav on mobile/tablet) */}
          <button
            type="button"
            onClick={() => setSafetyModalOpen(true)}
            aria-label="Abrir Botón de Seguridad"
            className="fixed right-3 bottom-[76px] z-50 flex min-h-[48px] items-center gap-2 rounded-full bg-[#D92D4B] px-4.5 text-sm font-extrabold text-white shadow-xl transition hover:scale-[1.03] hover:bg-[#BA203B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D92D4B] lg:right-6 lg:bottom-6 whitespace-nowrap"
          >
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <span>Seguridad</span>
          </button>

          {/* Mobile/Tablet Bottom Bar (Modo Personas Quick Nav) */}
          {appMode === 'personas' && (
            <nav
              aria-label="Navegación rápida móvil"
              className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-slate-800 dark:bg-[#0F1B33]/95 lg:hidden"
            >
              {(
                [
                  ['mapa', 'Mapa', MapPin],
                  ['rutas', 'Rutas', Footprints],
                  ['puntos', 'Puntos', ShieldCheck],
                  ['acompaname', 'Vivo', Radio],
                  ['seguimiento', 'Estado', FileSearch],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPersonasTab(id)}
                  className={`flex min-h-[44px] h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
                    personasTab === id
                      ? 'text-[#0F8F83] dark:text-[#2DD4BF]'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          )}

          <OfflineIndicator />

          {/* Report 3+1 Step Wizard Modal */}
          <ReportWizardModal
            open={reportWizardOpen}
            onClose={() => {
              setReportWizardOpen(false);
              setWizardInitCategory(null);
              setWizardInitLoc(null);
            }}
            barrios={barrios}
            publicReports={publicReports}
            initialCategory={wizardInitCategory}
            initialLocation={wizardInitLoc}
            darkMode={darkMode}
            onSubmitted={(code) => {
              setMapPickedLoc(null);
              setToastMsg(`Reporte registrado con código ${code}. Podés seguirlo en la pestaña Seguimiento.`);
              void loadAllData();
            }}
          />

          {/* Safety Button Modal */}
          <SafetyButtonModal
            open={safetyModalOpen}
            onClose={() => setSafetyModalOpen(false)}
            safePoints={safePoints}
            barrios={barrios}
            onNavigateSafePoint={handleNavigateSafeRoute}
          />
        </div>
      </APIProvider>
    </ErrorBoundary>
  );
}
