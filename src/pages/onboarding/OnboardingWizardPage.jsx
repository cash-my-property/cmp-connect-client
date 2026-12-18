import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import OnboardingLayout from './OnboardingLayout';
import StageProgressBar from './components/StageProgressBar';
import DetailsStage from './components/DetailsStage';
import DocumentsStage from './components/DocumentsStage';
import ReviewStage from './components/ReviewStage';
import SubmittedStage from './components/SubmittedStage';
import VerifiedStage from './components/VerifiedStage';
import { cmpConnectApi } from '../../services/cmpConnectApi';

// Backend detail path → form ki key (CONNECT_DETAIL_FIELDS, cmp-server utils/cmpConnectRules.js)
const PATH_TO_KEY = {
  signatoryFullName: 'signatoryName',
  'firstProject.name': 'projectName',
  'firstProject.community': 'projectCommunity',
  'firstProject.reraProjectNumber': 'projectRegistrationNumber',
  'firstProject.units': 'projectUnits',
  'firstProject.expectedHandover': 'projectHandover',
  'firstProject.escrowBank': 'escrowBank',
  'firstProject.escrowAccountNumber': 'escrowNumber'
};
const keyOf = (path) => PATH_TO_KEY[path] || path;
const COMMON_PATHS = ['tradeLicenceNumber', 'signatoryFullName', 'trnNumber', 'officeAddress', 'officialEmail', 'officialPhone', 'website', 'signatoryDesignation'];
const DETAIL_FIELDS = {
  AGENCY: [...COMMON_PATHS, 'numberOfAgents'].map((p) => [p, keyOf(p)]),
  DEVELOPER: [...COMMON_PATHS, 'dldDeveloperNumber', 'firstProject.name', 'firstProject.community', 'firstProject.reraProjectNumber', 'firstProject.units', 'firstProject.expectedHandover', 'firstProject.escrowBank', 'firstProject.escrowAccountNumber'].map((p) => [p, keyOf(p)])
};
const LINK_USED_MESSAGE = 'This link has already been used or replaced. If you already submitted your documents, CMP is reviewing them — you’ll get an email. Need to change something? Contact CMP.';

export default function OnboardingWizardPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const tokenParam = searchParams.get('token') || '';
  const initialType = searchParams.get('type') === 'developer' ? 'DEVELOPER' : 'AGENCY';
  const paramStage = parseInt(searchParams.get('stage') || '2', 10);

  const [token, setToken] = useState(tokenParam);
  const [accountType, setAccountType] = useState(initialType);
  // Token ke record se type aa gaya → badalna mana (warna loaded record khali ho kar overwrite hota)
  const [typeFromRecord, setTypeFromRecord] = useState(false);
  // 5 (submitted) / 6 (verified) sirf backend ke status ya asli submit se — URL ?stage= se nahi
  const [currentStage, setCurrentStage] = useState(paramStage >= 2 && paramStage <= 4 ? paramStage : 2);
  const [apiFeedback, setApiFeedback] = useState('');
  // Link ka masla (token nahi / istemal ho chuka / expire) → kuch save nahi hota, saaf batao
  const [linkProblem, setLinkProblem] = useState(tokenParam ? '' : 'This page only works from the link in your registration email. Open that link to continue your registration.');
  // Record se aayi values (form key → value): save par sirf badli hui bhejo, khali ki hui bhi ('' → backend null)
  const loadedRef = React.useRef({});
  // Record ke documents (backend ke optional / when flags) aur developer type
  const [recordDocs, setRecordDocs] = useState(null);
  const [isApiLoading, setIsApiLoading] = useState(false);

  // Agency form initial state
  const agencyInitial = {
    contactFirstName: 'Layla',
    contactLastName: 'Haddad',
    contactEmail: 'layla@cmpprime.ae',
    contactPhone: '+971 50 412 7781',
    companyName: 'CMP Prime Real Estate',
    companyType: 'Real estate brokerage',
    emirate: 'Abu Dhabi',
    tradeLicenceNumber: '771204',
    tradeLicenceStatus: 'Active',
    reraOrnNumber: 'ORN-28841',
    trnNumber: '100412887600003',
    numberOfAgents: '6 to 20',
    officeAddress: 'Office 1402, Marina Plaza, Dubai Marina',
    officialEmail: 'info@cmpprime.ae',
    officialPhone: '+971 4 455 0142',
    website: 'cmpprime.ae',
    signatoryName: 'Layla Haddad',
    signatoryDesignation: 'Managing Director',
    signatoryIsOwner: 'Yes',
    ownerName: 'Layla Haddad',
    ownerEmail: 'layla@cmpprime.ae',
    ownerMobile: '+971 50 412 7781',
    adminName: 'Karim Saleh',
    adminEmail: 'karim@cmpprime.ae',
    adminMobile: '+971 55 318 2240'
  };

  // Developer form initial state
  const developerInitial = {
    contactFirstName: 'Nasser',
    contactLastName: 'Al Ali',
    contactEmail: 'nasser@auroradev.ae',
    contactPhone: '+971 55 990 3312',
    companyName: 'Aurora Developments',
    developerType: 'Sub developer',
    emirate: 'Dubai',
    tradeLicenceNumber: '845112',
    dldDeveloperNumber: 'DLD-DEV-4417',
    trnNumber: '100412887600003',
    officeAddress: 'Office 2201, Burj Daman, DIFC, Dubai',
    officialEmail: 'info@auroradev.ae',
    officialPhone: '+971 4 332 0099',
    website: 'auroradev.ae',
    projectName: 'Aurora Heights',
    projectCommunity: 'Dubai Hills Estate',
    projectRegistrationNumber: 'RERA-P-7781',
    projectUnits: 214,
    projectHandover: 'Q4 2028',
    escrowBank: 'Emirates NBD',
    escrowNumber: 'AE07 0331 2345 6789 0123 456',
    signatoryName: 'Nasser Al Ali',
    signatoryDesignation: 'Managing Director',
    signatoryIsOwner: 'No',
    ownerName: 'Aurora Holding LLC',
    ownerEmail: 'owner@auroradev.ae',
    ownerMobile: '+971 55 990 3300',
    adminName: 'Mariam Haddad',
    adminEmail: 'mariam@auroradev.ae',
    adminMobile: '+971 50 772 3318'
  };

  // Upar ke objects sirf fields ki list hain — form hamesha khali shuru hota hai (koi demo value nahi).
  const blankOf = (obj) => Object.fromEntries(Object.keys(obj).map((k) => [k, '']));
  const [details, setDetails] = useState(() => {
    const sample = initialType === 'DEVELOPER' ? developerInitial : agencyInitial;
    return blankOf(sample);
  });

  // Documents sirf jo user upload kare (koi demo file nahi)
  const [documents, setDocuments] = useState({});

  // API #4: Load Portal State from token on mount if present
  useEffect(() => {
    if (!token) return;

    let isMounted = true;
    async function loadPortalData() {
      try {
        setIsApiLoading(true);
        const res = await cmpConnectApi.getPortal(token);
        if (!isMounted || !res?.data) return;

        const data = res.data;
        if (data.type) { setAccountType(data.type); setTypeFromRecord(true); }
        setApiFeedback(`Application ${data.code || data.companyName || ''} loaded.`);
        if (Array.isArray(data.docs)) setRecordDocs(data.docs);

        // Update details from server fields
        if (Array.isArray(data.fields)) {
          setDetails(prev => {
            const updated = { ...prev };
            const loaded = {};
            data.fields.forEach(f => {
              const key = PATH_TO_KEY[f.path] || f.path;
              const v = f.value === null || f.value === undefined ? '' : String(f.value);
              loaded[key] = v;
              if (v !== '') updated[key] = v;
            });
            loadedRef.current = loaded;
            // Record ka developer type (dikhane ke liye — details step isay save nahi karta)
            if (data.developerType) { updated.developerType = data.developerType; updated.developerTypeFromRecord = true; }
            if (data.companyName) updated.companyName = data.companyName;
            if (data.emirate) updated.emirate = data.emirate;
            if (data.orn) updated.reraOrnNumber = data.orn;
            return updated;
          });
        }

        // Update uploaded docs
        if (Array.isArray(data.docs)) {
          setDocuments(prev => {
            const docMap = { ...prev };
            data.docs.forEach(d => {
              if (d.uploaded) {
                docMap[d.key] = {
                  name: d.uploaded.fileName || `${d.key}.pdf`,
                  size: 'Cloudinary Hosted',
                  date: d.uploaded.uploadedAt ? new Date(d.uploaded.uploadedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Uploaded',
                  status: d.uploaded.status
                };
              }
            });
            return docMap;
          });
        }

        // Auto-advance stage based on onboarding status
        if (data.onboardingStatus === 'DOCS_SUBMITTED') {
          setCurrentStage(5);
        } else if (data.onboardingStatus === 'VERIFIED') {
          setCurrentStage(6);
        }
      } catch (err) {
        console.warn('Could not load live portal data via token:', err.message);
        // 404: submit ke baad link band ho jata hai (ya naya link aa gaya) — pakka nahi pata kaunsa, is liye dono batao
        setLinkProblem(err?.status === 404
          ? LINK_USED_MESSAGE
          : err?.status === 409 || err?.status === 410
            ? err.message
            : 'We could not open your application right now. Please try again in a moment.');
        setApiFeedback('');
      } finally {
        if (isMounted) setIsApiLoading(false);
      }
    }

    loadPortalData();
    return () => { isMounted = false; };
  }, [token]);

  // Handle switching account type
  const handleSwitchType = (type) => {
    if (type === accountType || typeFromRecord) return;
    setAccountType(type);
    // Naye type ke fields; jo dono mein hain (naam, email, signatory…) unki bhari hui value rehti hai — koi demo value nahi
    setDetails((prev) => {
      const next = blankOf(type === 'DEVELOPER' ? developerInitial : agencyInitial);
      Object.keys(next).forEach((k) => { if (prev[k] !== undefined && prev[k] !== '') next[k] = prev[k]; });
      return next;
    });
  };

  // API #5: Save Details step to backend
  const handleDetailsContinue = async ({ stay = false } = {}) => {
    // Units: khali = bhejo hi nahi; diya ho to 1 se kam nahi (backend min 1)
    const unitsRaw = String(details.projectUnits ?? '').trim();
    const units = unitsRaw === '' ? null : Number(unitsRaw);
    if (accountType === 'DEVELOPER' && units !== null && (!Number.isInteger(units) || units < 1)) {
      setApiFeedback('Number of units must be a whole number of at least 1, or leave it empty for now.');
      return;
    }
    if (linkProblem || !token) {
      setApiFeedback(linkProblem || 'Open this page from the link in your registration email to save your details.');
      return;
    }
    {
      try {
        setIsApiLoading(true);
        // Sirf woh fields jo record ke mukable badli hain. Khali ki hui field '' jati hai (backend null karta = saaf),
        // jo kabhi bhari hi nahi thi aur khali hai woh nahi jati (record ki value na mite)
        const payload = {};
        (DETAIL_FIELDS[accountType] || []).forEach(([path, key]) => {
          const cur = String(details[key] ?? '').trim();
          const was = String(loadedRef.current[key] ?? '').trim();
          if (cur === was) return;
          if (path === 'firstProject.units') payload[path] = cur === '' ? null : units;
          else payload[path] = cur;
        });
        if (!Object.keys(payload).length) {
          setApiFeedback('No changes to save.');
          if (!stay) setCurrentStage(3);
          return;
        }
        await cmpConnectApi.saveDetails(token, payload);
        // Jo save hua woh ab naya "loaded"
        (DETAIL_FIELDS[accountType] || []).forEach(([path, key]) => {
          if (path in payload) loadedRef.current = { ...loadedRef.current, [key]: String(details[key] ?? '').trim() };
        });
        setApiFeedback(stay ? 'Details saved. Open the same email link any time to continue.' : 'Details saved.');
      } catch (err) {
        // Stay on this step so the applicant can fix what the server rejected
        setApiFeedback(`Details not saved: ${err.message || 'please check the form and try again.'}`);
        return;
      } finally {
        setIsApiLoading(false);
      }
    }
    if (!stay) setCurrentStage(3);
  };

  // API #6: Upload document (single file multipart)
  const handleUploadFile = async (docKey, fileData) => {
    // Link ke bina kuch upload nahi hota — dikhawa "uploaded" nahi
    if (linkProblem || !token) {
      setApiFeedback(linkProblem || 'Open this page from the link in your registration email to upload documents.');
      return;
    }
    if (!fileData.fileObject) return;

    // Real application: the file only counts as uploaded once the server has it
    try {
      setIsApiLoading(true);
      await cmpConnectApi.uploadDocument(token, docKey, fileData.fileObject);
      setDocuments(prev => ({ ...prev, [docKey]: fileData }));
      setApiFeedback(`${fileData.name} uploaded.`);
    } catch (err) {
      setApiFeedback(`${fileData.name} was not uploaded: ${err.message || 'please try again.'}`);
    } finally {
      setIsApiLoading(false);
    }
  };

  // Remove file
  const handleRemoveFile = (docKey) => {
    setDocuments(prev => {
      const copy = { ...prev };
      delete copy[docKey];
      return copy;
    });
  };

  // API #7: Submit documents for review
  const handleSubmitReview = async () => {
    // Link ke bina "submitted" ka dawa nahi
    if (linkProblem || !token) {
      setApiFeedback(linkProblem || 'Open this page from the link in your registration email to submit.');
      return;
    }
    {
      try {
        setIsApiLoading(true);
        await cmpConnectApi.submit(token);
        setApiFeedback('Documents successfully submitted for CMP compliance review.');
      } catch (err) {
        // Stay on this step: the application was NOT submitted
        setApiFeedback(`Not submitted: ${err.message || 'please check your documents and try again.'}`);
        return;
      } finally {
        setIsApiLoading(false);
      }
    }
    setCurrentStage(5);
  };

  // Calculate percentage
  const percentage = useMemo(() => {
    if (currentStage >= 4) return 100;
    if (currentStage === 3) {
      return accountType === 'DEVELOPER' ? 85 : 78;
    }
    return accountType === 'DEVELOPER' ? 67 : 72;
  }, [currentStage, accountType]);

  const companyDisplayName = details.companyName || 'Your company';

  return (
    <OnboardingLayout
      title={accountType === 'DEVELOPER' ? 'Developer registration' : 'Company registration'}
      subtitle={`${accountType === 'DEVELOPER' ? 'Developer' : 'Real estate company'} · ${companyDisplayName}`}
      points={[
        "Everything saves as you go",
        "Come back any time with your email and password",
        "We check your documents against the official records",
        "You are told at every change of status"
      ]}
    >
      <div className="reg-card wide">
        {linkProblem && (
          <div className="note" role="alert" style={{ marginBottom: 16 }}>
            {linkProblem}
          </div>
        )}

        {/* API Status Feedback */}
        {apiFeedback && (
          <div
            className="note note-green"
            style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span>{apiFeedback}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setApiFeedback('')}
              style={{ padding: '0 6px', height: '24px' }}
            >
              ✕
            </button>
          </div>
        )}

        {/* Stepper Bar & Progress Meter */}
        <StageProgressBar
          currentStage={currentStage}
          onStageClick={(targetStage) => setCurrentStage(targetStage)}
          percentage={percentage}
          onSignOut={() => navigate('/signin')}
        />

        {/* Account Type Switcher */}
        {currentStage <= 3 && !typeFromRecord && (
          <div className="type-switch">
            <span className="faint">Registering as</span>
            <div role="group" aria-label="What you are registering">
              <button
                type="button"
                aria-pressed={accountType === 'AGENCY'}
                onClick={() => handleSwitchType('AGENCY')}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m14 10v-2a4 4 0 0 0-3-3.87" />
                </svg>
                Real estate company
              </button>
              <button
                type="button"
                aria-pressed={accountType === 'DEVELOPER'}
                onClick={() => handleSwitchType('DEVELOPER')}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                  <path d="M4 21V10l8-6 8 6v11M9 21v-6h6v6" />
                </svg>
                Developer
              </button>
            </div>
          </div>
        )}

        {/* Dynamic Stage Views */}
        {currentStage === 2 && (
          <DetailsStage
            accountType={accountType}
            details={details}
            onChange={setDetails}
            onContinue={handleDetailsContinue}
            onSaveLater={async () => { await handleDetailsContinue({ stay: true }); }}
          />
        )}

        {currentStage === 3 && (
          <DocumentsStage
            accountType={accountType}
            details={details}
            documents={documents}
            recordDocs={recordDocs}
            onUploadFile={handleUploadFile}
            onRemoveFile={handleRemoveFile}
            onContinue={() => setCurrentStage(4)}
            onBack={() => setCurrentStage(2)}
          />
        )}

        {currentStage === 4 && (
          <ReviewStage
            accountType={accountType}
            details={details}
            documents={documents}
            onEditSection={(stageNum) => setCurrentStage(stageNum)}
            onSubmit={handleSubmitReview}
            onBack={() => setCurrentStage(3)}
          />
        )}

        {/* Submit ke baad backend upload link band kar deta hai — documents badalna CMP ke zariye */}
        {currentStage === 5 && (
          <SubmittedStage
            documents={documents}
          />
        )}

        {currentStage === 6 && (
          <VerifiedStage
            accountType={accountType}
            details={details}
            documentsCount={Object.keys(documents).length}
            onSignOut={() => navigate('/onboarding')}
          />
        )}
      </div>
    </OnboardingLayout>
  );
}
