import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import useUnsavedChanges from '../../hooks/useUnsavedChanges';
import useActiveStepInView from '../../hooks/useActiveStepInView';
import { confirmDialog } from '../../components/common/Feedback';
import { SkeletonDetail } from '../../components/common/Skeleton';
import { useNavigate, useParams, NavLink } from 'react-router-dom';
import { FreeAllowanceNote } from '../../components/common/FreeAllowance';
import { CreditCostNote, listingWasLive } from '../../components/common/CreditCost';
import { useApp } from '../../context/AppContext';
import { rateOf, fmtDate, placementInfo, hasPlacement } from '../../utils/billing';
import cmpConnectApi from '../../services/cmpConnectApi';
import { buildListingDocuments } from '../../utils/listingDocuments';
import { validateUploadFiles, rulesFrom, settledSummary, MAX_LISTING_PHOTOS } from '../../utils/uploadLimits';
import LocationPicker from '../../components/common/LocationPicker';
import UnitNumberInput from '../../components/common/UnitNumberInput';
import PermitConflictLink, { permitConflictOf } from '../../components/common/PermitConflictLink';
import DescriptionCounter from '../../components/common/DescriptionCounter';
import {
  Check,
  Building,
  MapPin,
  FileText,
  DollarSign,
  Image as ImageIcon,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Save,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  AlertOctagon,
  Loader2,
  Trash2,
  Upload,
  ExternalLink,
  ShieldCheck,
  Send,
  XCircle,
  Archive,
  RotateCcw,
  UserCheck
} from 'lucide-react';

const STEPS = [
  { num: 1, label: 'Purpose and type' },
  { num: 2, label: 'Location' },
  { num: 3, label: 'Property details' },
  { num: 4, label: 'Amenities' },
  { num: 5, label: 'Price and terms' },
  { num: 6, label: 'Photos and media' },
  { num: 7, label: 'Review and publish' }
];

export default function EditPropertyPage() {
  const { authToken, can, account, creditRates } = useApp();
  const featureRate = rateOf(creditRates, 'featured');
  const premiumRate = rateOf(creditRates, 'premium');
  const boostRate = rateOf(creditRates, 'boost');
  const navigate = useNavigate();
  const { id } = useParams();

  const [currentStep, setCurrentStep] = useState(1);
  useActiveStepInView(currentStep);
  const [listingData, setListingData] = useState(null);
  const [options, setOptions] = useState(null);
  const [activeMembers, setActiveMembers] = useState([]);

  // For AGENCY accounts, only members with a BRN can be assigned
  const brnEligibleMembers = useMemo(() => {
    if (account?.accountType === 'AGENCY') {
      return activeMembers.filter((m) => Boolean(m.compliance?.brn));
    }
    return activeMembers;
  }, [activeMembers, account?.accountType]);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingDocKeys, setUploadingDocKeys] = useState(() => new Set());
  const isUploading = uploadingImage || uploadingDocKeys.size > 0;
  // Save / step save / action chal raha → photo / document badalna band (dono PATCH takra kar purani photos wapas la sakte)
  const filesLocked = isSaving;
  // Aakhri asli (picked) location — sirf doosri asli jagah chunne par unit number saaf
  const lastRealLocationIdRef = useRef(null);
  const [errorBanner, setErrorBanner] = useState(null);
  // 409 PERMIT_IN_USE_SAME_COMPANY → link to the listing already using this permit (cleared with the banner)
  const [permitConflict, setPermitConflict] = useState(null);
  useEffect(() => { if (!errorBanner) setPermitConflict(null); }, [errorBanner]);
  const [successBanner, setSuccessBanner] = useState(null);

  // Form Fields State
  const [formData, setFormData] = useState({
    listingPurpose: 'SALE',
    propertyCategory: 'RESIDENTIAL',
    propertyPlan: 'READY',
    propertyType: 'APARTMENT',
    propertyTitle: '',
    propertyTitleAr: '',
    propertyDescription: '',
    propertyDescriptionAr: '',
    listedBy: '',

    locationId: null,
    propertyLocation: '',
    propertyLatitude: '',
    propertyLongitude: '',

    propertyArea: '',
    propertyAreaUnit: 'sqft',
    propertyBuiltUpArea: '',
    propertyBedrooms: '2',
    propertyBathrooms: '2',
    unitNumber: '',
    parkingSpaces: '1',
    furnishingStatus: 'SEMI',
    availability: 'Vacant',
    referenceNumber: '',

    propertyAmenities: [],

    propertyPrice: '',
    downPayment: '',
    rentalPeriod: 'PER_YEAR',
    permitNumber: '',

    propertyImages: [],
    videoUrl: '',
    virtualTourUrl: '',
    documents: {},
    otherDocuments: []
  });

  // Rejection modal
  const [rejectModal, setRejectModal] = useState({ isOpen: false, reason: '' });

  // Load listing & options on mount
  const loadListingDetails = useCallback(async () => {
    if (!authToken || !id) return;

    setIsLoading(true);
    setErrorBanner(null);
    try {
      const [optRes, detailRes] = await Promise.all([
        cmpConnectApi.getListingOptions(authToken),
        cmpConnectApi.getListing(id, authToken)
      ]);

      if (optRes?.data) setOptions(optRes.data);

      const d = detailRes?.data;
      if (d) {
        setListingData(d);

        // Prepopulate form fields
        setFormData({
          listingPurpose: d.purpose || 'SALE',
          propertyCategory: d.category || 'RESIDENTIAL',
          propertyPlan: d.plan || 'READY',
          propertyType: d.type || 'APARTMENT',
          propertyTitle: d.title || '',
          propertyTitleAr: d.titleAr || '',
          propertyDescription: d.description || '',
          propertyDescriptionAr: d.descriptionAr || '',
          listedBy: d.listedBy?.id || '',

          locationId: d.locationId || null,
          propertyLocation: d.location || '',
          propertyLatitude: d.coordinates?.latitude ?? '',
          propertyLongitude: d.coordinates?.longitude ?? '',

          propertyArea: d.area ?? '',
          propertyAreaUnit: d.areaUnit || 'sqft',
          propertyBuiltUpArea: d.builtUpArea ?? '',
          // ?? not ||: a studio has 0 bedrooms and must not turn into 2
          propertyBedrooms: d.bedrooms != null ? String(d.bedrooms) : '',
          propertyBathrooms: d.bathrooms != null ? String(d.bathrooms) : '',
          unitNumber: d.unitNumber || '',
          parkingSpaces: d.parkingSpaces ?? '1',
          furnishingStatus: d.furnishingStatus || 'SEMI',
          availability: d.availability || 'Vacant',
          // No reference input: keep the saved one, else use the listing's CMP ID (CLID-…)
          referenceNumber: d.referenceNumber || d.listingRef || '',

          propertyAmenities: Array.isArray(d.amenities) ? d.amenities : [],

          propertyPrice: d.price ?? '',
          downPayment: d.downPayment ?? '',
          rentalPeriod: d.rentalPeriod || 'PER_YEAR',
          permitNumber: d.permitNumber || '',

          propertyImages: Array.isArray(d.images) ? d.images : [],
          videoUrl: d.videoUrl || '',
          virtualTourUrl: d.virtualTourUrl || '',
          documents: Array.isArray(d.documents)
            ? d.documents.reduce((acc, doc) => {
                if (doc.url) acc[doc.key] = { url: doc.url, public_id: doc.public_id, fileName: doc.fileName };
                return acc;
              }, {})
            : {},
          otherDocuments: Array.isArray(d.otherDocuments) ? d.otherDocuments : []
        });
      }

      // Load active members if assignable
      if (can('listings.assign')) {
        // limit 100: default 20 pe naye agents list se reh jate the
        const memRes = await cmpConnectApi.listMembers({ status: 'ACTIVE', limit: 100 }, authToken);
        if (Array.isArray(memRes?.data)) {
          setActiveMembers(memRes.data);
        }
      }
    } catch (err) {
      console.error('[EditProperty] Load error:', err);
      setErrorBanner(err.message || 'Failed to load listing.');
    } finally {
      setIsLoading(false);
    }
  }, [authToken, id, can, account]);

  useEffect(() => {
    loadListingDetails();
  }, [loadListingDetails]);

  // Freshly reload listing details and compliance issues when arriving at Step 7
  useEffect(() => {
    if (currentStep === 7 && listingData?.id && authToken) {
      cmpConnectApi.getListing(listingData.id, authToken)
        .then((res) => {
          if (res?.data) {
            setListingData(res.data);
          }
        })
        .catch((err) => console.warn('[Review reload error]', err));
    }
  }, [currentStep, listingData?.id, authToken]);

  // Available property types
  const availableTypes = useMemo(() => {
    if (!formData.listingPurpose || !formData.propertyCategory) {
      return [];
    }
    const { listingPurpose, propertyCategory, propertyPlan } = formData;
    const ruleBranch = options?.rules?.[listingPurpose]?.[propertyCategory]?.[propertyPlan] || {};
    let keys = Object.keys(ruleBranch);

    // Backend rules hi sach hain (off-plan mein sirf kuch types) — fallback sirf jab rules aaye hi na hon
    if (propertyCategory === 'COMMERCIAL' && !keys.length) {
      const isRent = listingPurpose === 'RENT';
      keys = [
        'OFFICES', 'RETAIL', 'SHOP', 'SHOWROOM', 'WAREHOUSE',
        'VILLA', 'BUILDING', 'FULL_FLOOR', 'HALF_FLOOR', 'LAND',
        isRent ? 'BULK_RENT_UNIT' : 'BULK_SALE_UNIT',
        'FACTORY', 'LABOR_CAMP', 'STAFF_ACCOMMODATION',
        'BUSINESS_CENTRE', 'CO_WORKING_SPACE', 'FARM', 'HOTEL_APARTMENT'
      ];
    } else if (propertyCategory === 'RESIDENTIAL' && !keys.length) {
      const isRent = listingPurpose === 'RENT';
      keys = [
        'APARTMENT', 'VILLA', 'TOWNHOUSE', 'PENTHOUSE', 'COMPOUND',
        'DUPLEX', 'FULL_FLOOR', 'HALF_FLOOR', 'BUILDING', 'LAND',
        isRent ? 'BULK_RENT_UNIT' : 'BULK_SALE_UNIT',
        'BUNGALOW', 'HOTEL_APARTMENT'
      ];
    } else if (keys.length === 0 && options?.typeLabels) {
      return Object.entries(options.typeLabels).map(([k, label]) => ({ key: k, label }));
    }

    const labelsMap = {
      APARTMENT: 'Apartment',
      VILLA: propertyCategory === 'COMMERCIAL' ? 'Commercial Villa' : 'Villa',
      TOWNHOUSE: 'Townhouse',
      PENTHOUSE: 'Penthouse',
      COMPOUND: 'Compound',
      DUPLEX: 'Duplex',
      FULL_FLOOR: 'Full Floor',
      HALF_FLOOR: 'Half Floor',
      BUILDING: 'Whole Building',
      LAND: propertyCategory === 'COMMERCIAL' ? 'Commercial Land' : 'Land',
      BULK_SALE_UNIT: 'Bulk Sale Unit',
      BULK_RENT_UNIT: 'Bulk Rent Unit',
      BUNGALOW: 'Bungalow',
      HOTEL_APARTMENT: 'Hotel & Hotel Apartment',
      OFFICES: 'Office Space',
      RETAIL: 'Retail',
      SHOP: 'Shop',
      SHOWROOM: 'Showroom',
      WAREHOUSE: 'Warehouse',
      FACTORY: 'Factory',
      LABOR_CAMP: 'Labor Camp',
      STAFF_ACCOMMODATION: 'Staff Accommodation',
      BUSINESS_CENTRE: 'Business Centre',
      CO_WORKING_SPACE: 'Co-working Space',
      FARM: 'Farm'
    };

    return keys.map((k) => ({
      key: k,
      label: labelsMap[k] || options?.typeLabels?.[k] || k
    }));
  }, [options, formData.listingPurpose, formData.propertyCategory, formData.propertyPlan]);

  // Active type rules for fields and documents
  const currentRules = useMemo(() => {
    if (!options?.rules) return null;
    const { listingPurpose, propertyCategory, propertyPlan, propertyType } = formData;
    return options.rules[listingPurpose]?.[propertyCategory]?.[propertyPlan]?.[propertyType] || null;
  }, [options, formData.listingPurpose, formData.propertyCategory, formData.propertyPlan, formData.propertyType]);

  // Documents: backend rules se (off-plan pe Oqood, ready pe Title deed)
  const documentList = useMemo(
    () => buildListingDocuments(currentRules, options?.docLabels),
    [currentRules, options?.docLabels]
  );

  // Helper to determine field rules (required, forbidden, optional) per selected property type
  const getFieldRule = useCallback((fieldName) => {
    if (currentRules?.fields?.[fieldName]) {
      return currentRules.fields[fieldName]; // 'required' | 'forbidden' | 'optional'
    }
    const type = String(formData.propertyType || '').toUpperCase();
    if (fieldName === 'propertyBuiltUpArea') {
      const requiredTypes = [
        'VILLA', 'TOWNHOUSE', 'COMPOUND', 'COMMERCIAL_VILLA',
        'COMMERCIAL_BUILDING', 'RESIDENTIAL_BUILDING', 'LAND',
        'COMMERCIAL_PLOT', 'FARM'
      ];
      return requiredTypes.includes(type) ? 'required' : 'forbidden';
    }
    if (fieldName === 'propertyBedrooms') {
      const forbiddenTypes = [
        'LAND', 'COMMERCIAL_PLOT', 'COMMERCIAL_BUILDING', 'RESIDENTIAL_BUILDING',
        'COMMERCIAL_UNIT', 'OFFICE', 'RETAIL', 'WAREHOUSE', 'SHOWROOM', 'FLOOR',
        'COMMERCIAL_BULK', 'FARM'
      ];
      return forbiddenTypes.includes(type) ? 'forbidden' : 'required';
    }
    if (fieldName === 'propertyBathrooms') {
      const forbiddenTypes = [
        'LAND', 'COMMERCIAL_PLOT', 'COMMERCIAL_BUILDING', 'RESIDENTIAL_BUILDING',
        'COMMERCIAL_UNIT', 'OFFICE', 'RETAIL', 'WAREHOUSE', 'SHOWROOM', 'FLOOR',
        'COMMERCIAL_BULK', 'COMMERCIAL_VILLA', 'FARM'
      ];
      return forbiddenTypes.includes(type) ? 'forbidden' : 'required';
    }
    if (fieldName === 'unitNumber') {
      const forbiddenTypes = ['RESIDENTIAL_BUILDING', 'RESIDENTIAL_BULK', 'COMMERCIAL_BULK', 'FARM'];
      // Unit number is optional on CMP Connect (server: CONNECT_OPTIONAL_FIELDS)
      return forbiddenTypes.includes(type) ? 'forbidden' : 'optional';
    }
    if (fieldName === 'furnishingStatus') {
      const forbiddenTypes = ['COMMERCIAL_PLOT', 'COMMERCIAL_BULK', 'FARM'];
      return forbiddenTypes.includes(type) ? 'forbidden' : 'required';
    }
    return 'optional';
  }, [currentRules, formData.propertyType]);

  // Available amenities (matches backend AMENITIES_CONFIG)
  const availableAmenities = useMemo(() => {
    if (options?.amenities?.[formData.propertyCategory]) {
      return options.amenities[formData.propertyCategory];
    }
    if (formData.propertyCategory === 'COMMERCIAL') {
      return [
        'Networked',
        'Covered Parking',
        'Shared Pool',
        'Shared Gym',
        'Dining in building',
        'Conference room',
        'Lobby in Building',
        'Vastu-compliant'
      ];
    }
    return [
      'Balcony',
      'Barbecue Area',
      'Built in Wardrobes',
      'Central A/C',
      'Covered Parking',
      'Private Gym',
      'Private Jacuzzi',
      'Kitchen Appliances',
      'Maids Room',
      'Pets Allowed',
      'Private Garden',
      'Private Pool',
      'Shared Pool',
      'Study',
      'View of Water',
      'Security',
      'Concierge',
      'Shared Spa',
      'Shared Gym',
      'Maid Service',
      'Walk-in Closet',
      'View of Landmark',
      "Children's Play Area",
      'Lobby in Building',
      "Children's Pool",
      'Vastu-compliant'
    ];
  }, [options, formData.propertyCategory]);

  const onHold = Boolean(listingData?.onHold || listingData?.adminHold?.active);
  const canActions = listingData?.can || {};
  // Archived / closed / kisi aur ki listing: dekh sakte hain, save nahi (backend 400/403 deta) — steps bina save ke khulen
  const viewOnly = onHold || Boolean(listingData && canActions.edit === false);
  const submitIssues = listingData?.submitIssues || [];
  const qualityTips = listingData?.qualityTips || [];
  // Server score only — no made-up default
  const qualityScore = listingData?.qualityScore ?? null;

  // Toggle amenity
  const handleToggleAmenity = (amenity) => {
    if (onHold) return;
    setFormData((prev) => {
      const exists = prev.propertyAmenities.includes(amenity);
      const next = exists
        ? prev.propertyAmenities.filter((a) => a !== amenity)
        : [...prev.propertyAmenities, amenity];
      return { ...prev, propertyAmenities: next };
    });
  };

  // Cloudinary Direct Upload for Photos
  // Photos ki taaza list (functional update + usi list ka PATCH — purani closure se hata hua photo wapas na aaye)
  const imagesRef = useRef(formData.propertyImages);
  imagesRef.current = formData.propertyImages;
  const setImages = (next) => {
    imagesRef.current = next;
    setFormData((prev) => ({ ...prev, propertyImages: next }));
  };

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    const input = e.target;
    if (!files.length || onHold) return;
    if (filesLocked) { input.value = ''; return; }

    setErrorBanner(null);
    const pre = validateUploadFiles(files, { ...rulesFrom(null, 'images'), maxCount: MAX_LISTING_PHOTOS, current: (imagesRef.current || []).length, noun: 'photo' });
    if (!pre.ok) { setErrorBanner(pre.error); input.value = ''; return; }

    setUploadingImage(true);
    try {
      const sigRes = await cmpConnectApi.getListingUploadSignature(listingData.id, authToken);
      const sig = sigRes?.data?.images;
      if (!sig) throw new Error('Could not get upload signature.');
      const check = validateUploadFiles(files, { ...rulesFrom(sigRes?.data, 'images'), noun: 'photo' });
      if (!check.ok) throw new Error(check.error);

      // Jo upload ho gayi wo rakho, fail hone wali batao
      const results = await Promise.allSettled(files.map((file) => cmpConnectApi.uploadListingFileToCloudinary(file, sig)));
      const { ok, failed, reason } = settledSummary(results);
      const newPhotos = ok.map((r) => ({ url: r.url, public_id: r.public_id }));

      if (newPhotos.length) {
        const updatedPhotos = [...(imagesRef.current || []), ...newPhotos];
        setImages(updatedPhotos);
        // Sirf photos save — baqi likhe fields "unsaved" hi rahen
        const res = await withoutMarkingSaved(() => cmpConnectApi.updateListing(listingData.id, { propertyImages: updatedPhotos }, authToken));
        markFieldsSaved({ propertyImages: updatedPhotos });
        if (res?.data) setListingData(res.data);
      }
      if (failed) {
        setErrorBanner(`${failed} of ${files.length} photo${files.length === 1 ? '' : 's'} failed to upload${reason ? `: ${reason}` : '.'}`);
      } else {
        setSuccessBanner('Photos uploaded successfully.');
      }
    } catch (err) {
      console.error('[Upload image error]', err);
      setErrorBanner(err.message || 'Image upload failed.');
    } finally {
      setUploadingImage(false);
      input.value = '';
    }
  };

  const handleRemoveImage = async (indexToRemove) => {
    if (onHold || uploadingImage || filesLocked) return;
    const updatedPhotos = (imagesRef.current || []).filter((_, i) => i !== indexToRemove);
    setImages(updatedPhotos);
    try {
      const res = await withoutMarkingSaved(() => cmpConnectApi.updateListing(listingData.id, { propertyImages: updatedPhotos }, authToken));
      markFieldsSaved({ propertyImages: updatedPhotos });
      if (res?.data) setListingData(res.data);
    } catch (err) {
      console.error('[Remove photo error]', err);
      setErrorBanner(err.message || 'Could not remove the photo.');
    }
  };

  // Cloudinary Direct Upload for Documents (har document apni jagah — ek saath kai upload ho sakte hain)
  const handleDocUpload = async (docKey, e) => {
    const file = e.target.files?.[0];
    const input = e.target;
    if (!file || onHold) return;
    if (filesLocked) { input.value = ''; return; }

    setErrorBanner(null);
    const pre = validateUploadFiles([file], { ...rulesFrom(null, 'documents'), noun: 'document' });
    if (!pre.ok) { setErrorBanner(pre.error); input.value = ''; return; }

    setUploadingDocKeys((prev) => new Set(prev).add(docKey));
    try {
      const sigRes = await cmpConnectApi.getListingUploadSignature(listingData.id, authToken);
      const sig = sigRes?.data?.docs;
      if (!sig) throw new Error('Could not get doc upload signature.');
      const check = validateUploadFiles([file], { ...rulesFrom(sigRes?.data, 'documents'), noun: 'document' });
      if (!check.ok) throw new Error(check.error);

      const uploaded = await cmpConnectApi.uploadListingFileToCloudinary(file, sig);
      const entry = { url: uploaded.url, public_id: uploaded.public_id, fileName: file.name };

      setFormData((prev) => ({ ...prev, documents: { ...prev.documents, [docKey]: entry } }));
      const res = await withoutMarkingSaved(() => cmpConnectApi.updateListing(listingData.id, { documents: { [docKey]: entry } }, authToken));
      markFieldsSaved((b) => ({ documents: { ...(b.documents || {}), [docKey]: entry } }));
      if (res?.data) setListingData(res.data);
      setSuccessBanner('Document uploaded successfully.');
    } catch (err) {
      console.error('[Doc upload error]', err);
      setErrorBanner(err.message || 'Document upload failed.');
    } finally {
      setUploadingDocKeys((prev) => { const next = new Set(prev); next.delete(docKey); return next; });
      input.value = '';
    }
  };

  const handleRemoveDoc = async (docKey) => {
    if (onHold || uploadingDocKeys.has(docKey) || filesLocked) return;
    const dropKey = (docs) => { const next = { ...(docs || {}) }; delete next[docKey]; return next; };
    setFormData((prev) => ({ ...prev, documents: dropKey(prev.documents) }));

    try {
      const res = await withoutMarkingSaved(() => cmpConnectApi.updateListing(listingData.id, { documents: { [docKey]: null } }, authToken));
      markFieldsSaved((b) => ({ documents: dropKey(b.documents) }));
      if (res?.data) setListingData(res.data);
    } catch (err) {
      console.error('[Remove doc error]', err);
    }
  };

  // Save current changes to backend
  const handleSaveChanges = async () => {
    if (viewOnly) {
      setErrorBanner(onHold ? 'This listing is on hold by CMP and cannot be edited.' : 'This listing cannot be edited in its current status.');
      return;
    }

    if (!authToken || !listingData?.id) return;

    setIsSaving(true);
    setErrorBanner(null);
    setSuccessBanner(null);

    try {
      const payload = {
        listingPurpose: formData.listingPurpose,
        propertyCategory: formData.propertyCategory,
        propertyPlan: formData.propertyPlan,
        propertyType: formData.propertyType,
        propertyTitle: formData.propertyTitle.trim(),
        propertyTitleAr: formData.propertyTitleAr.trim() || undefined,
        propertyDescription: formData.propertyDescription.trim() || undefined,
        propertyDescriptionAr: formData.propertyDescriptionAr.trim() || undefined,

        // Picked location → only locationId (backend fills propertyLocation + lat/lng); typed by hand → free text
        ...(formData.locationId ? { locationId: formData.locationId } : {
          locationId: null,
          propertyLocation: formData.propertyLocation,
          propertyLatitude: Number(formData.propertyLatitude) || undefined,
          propertyLongitude: Number(formData.propertyLongitude) || undefined
        }),

        propertyArea: formData.propertyArea ? Number(formData.propertyArea) : null,
        propertyAreaUnit: formData.propertyAreaUnit || 'sqft',
        propertyBuiltUpArea: formData.propertyBuiltUpArea ? Number(formData.propertyBuiltUpArea) : null,
        propertyBedrooms: formData.propertyBedrooms,
        propertyBathrooms: formData.propertyBathrooms,
        unitNumber: formData.unitNumber || null,
        parkingSpaces: formData.parkingSpaces === '' || formData.parkingSpaces == null ? null : Number(formData.parkingSpaces),
        furnishingStatus: formData.furnishingStatus,
        availability: formData.availability,
        referenceNumber: formData.referenceNumber || listingData?.listingRef || null,
        propertyAmenities: (formData.propertyAmenities || []).filter((a) => availableAmenities.includes(a)),

        propertyPrice: formData.propertyPrice ? Number(formData.propertyPrice) : null,
        downPayment: formData.downPayment ? Number(formData.downPayment) : null,
        rentalPeriod: formData.listingPurpose === 'RENT' ? formData.rentalPeriod : null,
        permitNumber: formData.permitNumber || null,

        videoUrl: formData.videoUrl || null,
        virtualTourUrl: formData.virtualTourUrl || null
      };

      const res = await cmpConnectApi.updateListing(listingData.id, payload, authToken);
      if (res?.data) {
        setListingData(res.data);
      }
      markClean();
      setSuccessBanner('Listing changes saved successfully.');
    } catch (err) {
      console.error('[Save error]', err);
      const msg = err.response?.data?.message || err.message || 'Failed to save changes.';
      setErrorBanner(msg);
      setPermitConflict(permitConflictOf(err));
    } finally {
      setIsSaving(false);
    }
  };

  // Build step-specific payload according to API guide section 7.4
  const getStepPayload = (stepNum) => {
    switch (stepNum) {
      case 1: {
        const payload = {
          listingPurpose: formData.listingPurpose,
          propertyCategory: formData.propertyCategory,
          propertyPlan: formData.propertyPlan,
          propertyType: formData.propertyType,
          propertyTitle: formData.propertyTitle.trim(),
          propertyTitleAr: formData.propertyTitleAr.trim() || undefined,
          propertyDescription: formData.propertyDescription.trim() || undefined,
          propertyDescriptionAr: formData.propertyDescriptionAr.trim() || undefined
        };
        if (can('listings.assign') && formData.listedBy) {
          payload.listedBy = formData.listedBy;
        }
        return payload;
      }
      case 2:
        return formData.locationId ? { locationId: formData.locationId } : {
          locationId: null,
          propertyLocation: formData.propertyLocation,
          propertyLatitude: Number(formData.propertyLatitude) || null,
          propertyLongitude: Number(formData.propertyLongitude) || null
        };
      case 3: {
        const bAreaRule = getFieldRule('propertyBuiltUpArea');
        const bedsRule = getFieldRule('propertyBedrooms');
        const bathsRule = getFieldRule('propertyBathrooms');
        const unitRule = getFieldRule('unitNumber');
        const furnRule = getFieldRule('furnishingStatus');
        return {
          propertyArea: formData.propertyArea ? Number(formData.propertyArea) : null,
          propertyAreaUnit: formData.propertyAreaUnit || 'sqft',
          propertyBuiltUpArea: bAreaRule !== 'forbidden' && formData.propertyBuiltUpArea ? Number(formData.propertyBuiltUpArea) : null,
          propertyBedrooms: bedsRule !== 'forbidden' ? formData.propertyBedrooms : null,
          propertyBathrooms: bathsRule !== 'forbidden' ? formData.propertyBathrooms : null,
          unitNumber: unitRule !== 'forbidden' ? (formData.unitNumber || null) : null,
          parkingSpaces: formData.parkingSpaces ? Number(formData.parkingSpaces) : 0,
          furnishingStatus: furnRule !== 'forbidden' ? formData.furnishingStatus : null,
          availability: formData.availability,
          referenceNumber: formData.referenceNumber || listingData?.listingRef || null
        };
      }
      case 4:
        return {
          propertyAmenities: (formData.propertyAmenities || []).filter((a) => availableAmenities.includes(a))
        };
      case 5:
        return {
          propertyPrice: formData.propertyPrice ? Number(formData.propertyPrice) : null,
          downPayment: formData.downPayment ? Number(formData.downPayment) : null,
          rentalPeriod: formData.listingPurpose === 'RENT' ? formData.rentalPeriod : null,
          permitNumber: formData.permitNumber || null
        };
      case 6:
        return {
          propertyImages: formData.propertyImages,
          videoUrl: formData.videoUrl || null,
          virtualTourUrl: formData.virtualTourUrl || null
        };
      default:
        return {};
    }
  };

  // Save current step to backend and advance to next step
  const handleSaveAndContinue = async () => {
    if (viewOnly) {
      setCurrentStep((prev) => Math.min(7, prev + 1));
      return;
    }

    if (!authToken || !listingData?.id) {
      setCurrentStep((prev) => Math.min(7, prev + 1));
      return;
    }

    setIsSaving(true);
    setErrorBanner(null);

    try {
      if (currentStep === 1) {
        if (!formData.propertyTitle.trim()) {
          throw new Error('Listing title is required.');
        }
        if (can('listings.assign') && account?.accountType === 'AGENCY' && !account?.compliance?.brn && !account?.brn && !formData.listedBy) {
          throw new Error('As an agency administrator without a broker licence (BRN), you must assign this listing to an agent.');
        }
      } else if (currentStep === 3) {
        if (!formData.propertyArea || Number(formData.propertyArea) <= 0) {
          throw new Error('Area size is required.');
        }
        if (getFieldRule('propertyBuiltUpArea') === 'required' && (!formData.propertyBuiltUpArea || Number(formData.propertyBuiltUpArea) <= 0)) {
          throw new Error('Built-Up Area (BUA) is required for this property type.');
        }
      }

      const stepPayload = getStepPayload(currentStep);
      const res = await cmpConnectApi.updateListing(listingData.id, stepPayload, authToken);
      if (res?.data) {
        setListingData(res.data);
      }
      markClean();

      setCurrentStep((prev) => Math.min(7, prev + 1));
    } catch (err) {
      console.error('[Step save error]', err);
      const msg = err.response?.data?.message || err.message || 'Failed to save step.';
      setErrorBanner(msg);
      setPermitConflict(permitConflictOf(err));
    } finally {
      setIsSaving(false);
    }
  };

  // Step navigator tab click handler (auto-saves current step)
  const handleNavigateToStep = async (targetStep) => {
    if (targetStep === currentStep || isUploading) return;
    setErrorBanner(null);

    if (!viewOnly && authToken && listingData?.id && currentStep < 7) {
      setIsSaving(true);
      try {
        const stepPayload = getStepPayload(currentStep);
        const res = await cmpConnectApi.updateListing(listingData.id, stepPayload, authToken);
        if (res?.data) {
          setListingData(res.data);
        }
        markClean();
      } catch (err) {
        // The step did not save (e.g. 409 permit already used): say so and stay here, like "Next step" does —
        // moving on silently would lose the change without the agent knowing.
        console.warn('[Auto-save step error]', err);
        setErrorBanner(err.response?.data?.message || err.message || 'Failed to save this step.');
        setPermitConflict(permitConflictOf(err));
        return;
      } finally {
        setIsSaving(false);
      }
    }

    setCurrentStep(targetStep);
  };

  // Status Action Handlers
  const handleAction = async (actionFn, successMsg) => {
    setIsSaving(true);
    setErrorBanner(null);
    try {
      const res = await actionFn();
      if (res?.data) setListingData(res.data);
      setSuccessBanner(successMsg);
      await loadListingDetails();
    } catch (err) {
      console.error('[Action error]', err);
      setErrorBanner(err.message || 'Action failed.');
      setPermitConflict(permitConflictOf(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = () => {
    handleAction(
      () => cmpConnectApi.submitListing(listingData.id, authToken),
      'Listing submitted for approval.'
    );
  };

  const handleApprove = () => {
    handleAction(
      () => cmpConnectApi.approveListing(listingData.id, authToken),
      'Listing approved and live.'
    );
  };

  const handleConfirmReject = () => {
    if (!rejectModal.reason.trim()) {
      alert('Please specify a rejection reason.');
      return;
    }
    const reason = rejectModal.reason.trim();
    setRejectModal({ isOpen: false, reason: '' });
    handleAction(
      () => cmpConnectApi.rejectListing(listingData.id, reason, authToken),
      'Listing rejected.'
    );
  };

  const handlePublish = () => {
    handleAction(
      () => cmpConnectApi.publishListing(listingData.id, authToken),
      'Listing is now live.'
    );
  };

  const handleUnpublish = () => {
    handleAction(
      () => cmpConnectApi.unpublishListing(listingData.id, authToken),
      'Listing unpublished.'
    );
  };

  // Paid placement (credits) — Featured / Premium
  const handlePlacement = async (kind) => {
    const r = { PREMIUM: premiumRate, FEATURED: featureRate, BOOST: boostRate }[kind];
    const label = { PREMIUM: 'Premium placement', FEATURED: 'Featured placement', BOOST: 'Smart Boost' }[kind];
    const days = r?.durationDays || 7;
    const extend = hasPlacement(listingData, kind);
    if (!await confirmDialog(`${extend ? 'Extend' : 'Turn on'} ${label} for ${days} days?

This uses ${r?.credits != null ? Number(r.credits).toLocaleString('en-US') : 'the listed'} credits from your wallet.`)) return;
    handleAction(
      () => (kind === 'PREMIUM' ? cmpConnectApi.premiumListing(listingData.id) : kind === 'BOOST' ? cmpConnectApi.boostListing(listingData.id) : cmpConnectApi.featureListing(listingData.id)),
      `${label} is on for ${days} days.`
    );
  };

  const handleArchive = () => {
    handleAction(
      () => cmpConnectApi.archiveListing(listingData.id, authToken),
      'Listing moved to archive.'
    );
  };

  const handleRestore = () => {
    handleAction(
      () => cmpConnectApi.restoreListing(listingData.id, authToken),
      'Listing restored to Draft.'
    );
  };

  const handleDelete = async () => {
    if (!await confirmDialog('Are you sure you want to delete this listing?')) return;
    try {
      await cmpConnectApi.deleteListing(listingData.id, authToken);
      alert('Listing deleted.');
      navigate('/properties');
    } catch (err) {
      setErrorBanner(err.message || 'Failed to delete listing.');
    }
  };

  const handleAgentChange = async (newAgentId) => {
    if (!newAgentId || onHold) return;
    try {
      const res = await cmpConnectApi.assignListing(listingData.id, newAgentId, authToken);
      if (res?.data) setListingData(res.data);
      setFormData((prev) => ({ ...prev, listedBy: newAgentId }));
      setSuccessBanner('Agent assignment updated.');
    } catch (err) {
      setErrorBanner(err.response?.data?.message || err.message || 'Failed to change agent.');
    }
  };

  // Bina save badlav → chhodne se pehle poochho (save API kamyab hone par khud saved)
  const { markClean, markFieldsSaved, withoutMarkingSaved } = useUnsavedChanges(formData, { ready: Boolean(listingData), saveEndpoint: /\/listings\// });
  useEffect(() => { if (formData.locationId) lastRealLocationIdRef.current = formData.locationId; }, [formData.locationId]);

  if (isLoading && !listingData) {
    return (
      <SkeletonDetail sections={3} fields={4} media label="Loading listing" />
    );
  }

  return (
    <div>
      {/* Top Header */}
      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '18px'
        }}
      >
        <div>
          <div className="row" style={{ gap: '10px', alignItems: 'center' }}>
            <h1 style={{ fontSize: '24px', margin: 0, letterSpacing: '-0.02em' }}>
              Edit listing
            </h1>
            {listingData?.listingRef && (
              <span className="badge badge-brand" style={{ fontSize: '13px', fontWeight: 800 }}>
                {listingData.listingRef}
              </span>
            )}
            {listingData?.status && (
              <span
                className={`badge ${
                  onHold
                    ? 'badge-danger'
                    : listingData?.status === 'LIVE'
                    ? 'badge-brand'
                    : listingData?.status === 'PENDING_APPROVAL'
                    ? 'badge-warning'
                    : listingData?.status === 'REJECTED'
                    ? 'badge-danger'
                    : 'badge-neutral'
                }`}
              >
                {onHold ? 'ON HOLD' : listingData?.status === 'PENDING_APPROVAL' ? 'IN REVIEW' : listingData?.status}
              </span>
            )}
          </div>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: '13.5px' }}>
            {listingData?.status === 'LIVE'
              ? 'Changes to a live listing reflect immediately on public portals and apps.'
              : listingData?.status === 'PENDING_APPROVAL'
              ? 'This listing is in review. You can edit details; it stays in review without needing resubmission, but must remain complete.'
              : listingData?.status === 'REJECTED'
              ? 'This listing was rejected. Review the notes, make fixes, and resubmit for approval.'
              : 'Complete all required steps and submit for agency approval.'}
          </p>
        </div>

        {/* Action Header Buttons */}
        <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
          <NavLink to="/properties" className="btn btn-outline btn-sm">
            Back to portfolio
          </NavLink>

          {/* Submit */}
          {canActions.submit && !onHold && (
            <button
              type="button"
              className="btn btn-accent btn-sm"
              disabled={isSaving || isUploading || submitIssues.length > 0}
              title={submitIssues.length > 0 ? `Fix ${submitIssues.length} issue${submitIssues.length === 1 ? '' : 's'} in Review before submitting` : undefined}
              onClick={handleSubmit}
            >
              <Send size={14} />
              <span>Submit for approval</span>
            </button>
          )}

          {/* Approve / Reject */}
          {canActions.approve && !onHold && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'var(--cmp-success)', color: '#FFF' }}
              disabled={isSaving || isUploading}
              onClick={handleApprove}
            >
              <CheckCircle2 size={14} />
              <span>Approve</span>
            </button>
          )}

          {canActions.reject && !onHold && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'var(--cmp-danger)', color: '#FFF' }}
              disabled={isSaving || isUploading}
              onClick={() => setRejectModal({ isOpen: true, reason: '' })}
            >
              <XCircle size={14} />
              <span>Reject</span>
            </button>
          )}

          {/* Publish / Unpublish */}
          {canActions.publish && !onHold && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isSaving || isUploading}
              onClick={handlePublish}
            >
              <CheckCircle2 size={14} />
              <span>Publish</span>
            </button>
          )}

          {canActions.unpublish && !onHold && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={isSaving || isUploading}
              onClick={handleUnpublish}
            >
              <XCircle size={14} />
              <span>Unpublish</span>
            </button>
          )}

          {/* Paid placement (credits) */}
          {placementInfo(listingData) && (
            <span className={`badge ${placementInfo(listingData).badge}`} style={{ alignSelf: 'center' }}>
              {placementInfo(listingData).label} until {fmtDate(placementInfo(listingData).until) || '—'}
            </span>
          )}
          {canActions.feature && !onHold && (
            <button type="button" className="btn btn-outline btn-sm" disabled={isSaving || isUploading} onClick={() => handlePlacement('FEATURED')}>
              <span>{hasPlacement(listingData, 'FEATURED') ? 'Extend Featured' : 'Make Featured'}{featureRate ? ` · ${featureRate.credits} credits` : ''}</span>
            </button>
          )}
          {canActions.premium && !onHold && (
            <button type="button" className="btn btn-outline btn-sm" disabled={isSaving || isUploading} onClick={() => handlePlacement('PREMIUM')}>
              <span>{hasPlacement(listingData, 'PREMIUM') ? 'Extend Premium' : 'Make Premium'}{premiumRate ? ` · ${premiumRate.credits} credits` : ''}</span>
            </button>
          )}
          {canActions.boost && !onHold && (
            <button type="button" className="btn btn-outline btn-sm" disabled={isSaving || isUploading} onClick={() => handlePlacement('BOOST')}>
              <span>{hasPlacement(listingData, 'BOOST') ? 'Extend Smart Boost' : 'Smart Boost'}{boostRate ? ` · ${boostRate.credits} credits` : ''}</span>
            </button>
          )}

          {/* Save Button */}
          {!onHold && canActions.edit !== false && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isSaving || isUploading}
              onClick={handleSaveChanges}
            >
              {isSaving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
              <span>Save changes</span>
            </button>
          )}

          {/* Archive / Restore */}
          {canActions.archive && !onHold && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={isSaving || isUploading}
              onClick={handleArchive}
              title="Archive listing"
            >
              <Archive size={14} />
            </button>
          )}

          {canActions.restore && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={isSaving || isUploading}
              onClick={handleRestore}
              title="Restore to Draft"
            >
              <RotateCcw size={14} />
            </button>
          )}

          {/* Delete */}
          {canActions.delete && !onHold && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={isSaving || isUploading}
              onClick={handleDelete}
              style={{ color: 'var(--cmp-danger)' }}
              title="Delete listing"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {/* On-Hold Banner */}
      {onHold && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            marginBottom: '18px',
            background: 'var(--cmp-danger-subtle)',
            border: '2px solid var(--cmp-danger)',
            color: 'var(--cmp-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px'
          }}
        >
          <AlertOctagon size={24} style={{ flexShrink: 0 }} />
          <div>
            <strong style={{ fontSize: '15px' }}>On Hold by CMP Administration</strong>
            <p style={{ margin: '2px 0 0', fontSize: '13px' }}>
              {listingData?.holdReason || listingData?.adminHold?.reason || 'Contact CMP support for resolution.'}
            </p>
          </div>
        </div>
      )}

      {/* In-Review Information Banner */}
      {listingData?.status === 'PENDING_APPROVAL' && !onHold && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            marginBottom: '18px',
            background: 'rgba(197, 138, 44, 0.08)',
            border: '1px solid rgba(197, 138, 44, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <AlertCircle size={22} style={{ color: 'var(--cmp-warning, #c58a2c)', flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: '14px', color: 'var(--cmp-warning, #c58a2c)' }}>In Review (Pending Approval)</strong>
              <p style={{ margin: '2px 0 0', fontSize: '13px', color: 'var(--cmp-text-muted)' }}>
                You can edit this listing while waiting for agency approval. It stays in review without needing resubmission, but every save must remain complete.
              </p>
            </div>
          </div>
          {/* Approve / Reject live only in the page header (top) */}
        </div>
      )}

      {/* Rejection Note Banner */}
      {listingData?.status === 'REJECTED' && listingData?.rejectionReason && (
        <div
          className="card"
          style={{
            padding: '14px 18px',
            marginBottom: '18px',
            background: 'var(--cmp-danger-subtle)',
            border: '1px solid var(--cmp-danger)',
            color: 'var(--cmp-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px'
          }}
        >
          <AlertCircle size={22} style={{ flexShrink: 0 }} />
          <div>
            <strong style={{ fontSize: '14px' }}>Listing was rejected by compliance</strong>
            <p style={{ margin: '2px 0 0', fontSize: '13px' }}>
              {listingData.rejectionReason}
            </p>
          </div>
        </div>
      )}

      {/* Muft listings khatam — sirf tab jab listing abhi live nahi */}
      {listingData && listingData.status !== 'LIVE' && <FreeAllowanceNote kind="LISTING" onlyWhenOut />}
      {/* Plan wale: pehli dafa live hone par credits (GET /listings/:id/price) */}
      {listingData?.id && !listingWasLive(listingData) && (canActions.publish || canActions.submit || canActions.approve) && (
        <CreditCostNote kind="LISTING" listingId={listingData.id} location={listingData.propertyLocation || listingData.location} style={{ marginBottom: '16px' }} />
      )}

      {viewOnly && !onHold && (
        <div className="card" role="status" style={{ padding: '12px 16px', marginBottom: '16px', fontSize: '14px' }}>
          View only: a listing that is {String(listingData?.status || '').toLowerCase().replace('_', ' ')} cannot be edited. You can still look through every step.
        </div>
      )}

      {/* Error / Success Toast Alerts */}
      {errorBanner && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            marginBottom: '18px',
            background: 'var(--cmp-danger-subtle)',
            border: '1px solid var(--cmp-danger)',
            color: 'var(--cmp-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <AlertCircle size={16} />
          <span style={{ fontSize: '13.5px' }}>{errorBanner}</span>
          <PermitConflictLink conflict={permitConflict} style={{ marginLeft: 'auto' }} />
        </div>
      )}

      {successBanner && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            marginBottom: '18px',
            background: 'var(--cmp-brand-subtle)',
            border: '1px solid var(--cmp-brand)',
            color: 'var(--cmp-brand)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <CheckCircle2 size={16} />
          <span style={{ fontSize: '13.5px', fontWeight: 600 }}>{successBanner}</span>
        </div>
      )}

      <div
        className="wizard-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(220px, 260px) minmax(0, 1fr)',
          gap: '24px',
          alignItems: 'start'
        }}
      >
        {/* Left Step Navigator & Quality Meter */}
        <aside className="wizard-aside" style={{ display: 'grid', gap: '16px' }}>
          <ol className="wizard-steps" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '4px' }}>
            {STEPS.map((s) => {
              const isActive = currentStep === s.num;
              return (
                <li key={s.num}>
                  <button
                    type="button"
                    onClick={() => handleNavigateToStep(s.num)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: 'var(--cmp-radius-md)',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: isActive ? 700 : 500,
                      textAlign: 'start',
                      background: isActive
                        ? 'var(--cmp-brand-subtle)'
                        : 'transparent',
                      color: isActive
                        ? 'var(--cmp-brand)'
                        : 'var(--cmp-text-muted)'
                    }}
                  >
                    <span
                      style={{
                        display: 'grid',
                        placeItems: 'center',
                        width: '22px',
                        height: '22px',
                        borderRadius: '50%',
                        fontSize: '11px',
                        fontWeight: 700,
                        background: isActive ? 'var(--cmp-brand)' : 'var(--cmp-border)',
                        color: isActive ? '#FFFFFF' : 'var(--cmp-text-faint)'
                      }}
                    >
                      {s.num}
                    </span>
                    <span>{s.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Quality Score Meter */}
          <div className="card" style={{ padding: '16px' }}>
            <p className="faint" style={{ margin: 0, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>
              Quality Score
            </p>
            <p style={{ margin: '6px 0 10px', fontSize: '28px', fontWeight: 800, color: 'var(--cmp-brand)' }}>
              {qualityScore ?? '—'}
              <span className="faint" style={{ fontSize: '14px', fontWeight: 600 }}>/100</span>
            </p>
            <div style={{ height: '6px', borderRadius: '3px', background: 'var(--cmp-border)', overflow: 'hidden' }}>
              <div style={{ width: `${qualityScore ?? 0}%`, height: '100%', background: 'var(--cmp-brand)', transition: 'width 0.3s ease' }} />
            </div>

            {qualityTips.length > 0 && (
              <ul className="muted" style={{ margin: '14px 0 0', paddingLeft: '16px', display: 'grid', gap: '6px', fontSize: '12px' }}>
                {qualityTips.map((tip, idx) => (
                  <li key={idx}>
                    {tip.tip} <span className="faint">+{tip.points}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Listed Agent Box */}
          {can('listings.assign') ? (
            <div className="card" style={{ padding: '16px' }}>
              <label style={{ margin: '0 0 6px', fontSize: '12px', fontWeight: 700 }}>
                Listing Assignment ("Listed under")
                {account?.accountType === 'AGENCY' && !account?.compliance?.brn && !account?.brn && (
                  <span style={{ color: 'var(--cmp-danger)', marginLeft: '4px' }}>*</span>
                )}
              </label>
              <select
                disabled={onHold}
                value={formData.listedBy}
                onChange={(e) => handleAgentChange(e.target.value)}
                style={{ width: '100%' }}
              >
                {account?.accountType === 'AGENCY' && !account?.compliance?.brn && !account?.brn ? (
                  <option value="">-- Choose an agent with BRN (Required) --</option>
                ) : (
                  <option value="">-- Current user --</option>
                )}
                {brnEligibleMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} {m.compliance?.brn ? `(BRN: ${m.compliance.brn})` : ''}
                  </option>
                ))}
              </select>
              {account?.accountType === 'AGENCY' && !account?.compliance?.brn && !account?.brn && (
                <p className="faint" style={{ fontSize: '11px', margin: '6px 0 0', color: 'var(--cmp-warning)' }}>
                  As an agency administrator without a BRN, you must assign this listing to a licensed agent.
                </p>
              )}
            </div>
          ) : (
            <div className="card" style={{ padding: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <label style={{ margin: 0, fontSize: '12px', fontWeight: 700 }}>
                  Listing Agent
                </label>
                <span className="badge badge-brand" style={{ fontSize: '10.5px' }}>
                  Assigned
                </span>
              </div>
              <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--cmp-text)' }}>
                {listingData?.listedBy?.fullName || account?.fullName || 'Assigned Agent'}
                {(listingData?.listedBy?.compliance?.brn || listingData?.listedBy?.brn || account?.compliance?.brn || account?.brn) && (
                  <span style={{ marginLeft: '6px', fontSize: '12px', color: 'var(--cmp-brand)', fontWeight: 600 }}>
                    (BRN: {listingData?.listedBy?.compliance?.brn || listingData?.listedBy?.brn || account?.compliance?.brn || account?.brn})
                  </span>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Wizard Form Body */}
        <div className="card" style={{ padding: '24px' }}>
          {/* STEP 1: Purpose & Type */}
          {currentStep === 1 && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Purpose and Type
              </h2>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label>Purpose</label>
                  <select
                    disabled={onHold}
                    value={formData.listingPurpose}
                    onChange={(e) => setFormData({ ...formData, listingPurpose: e.target.value })}
                  >
                    <option value="SALE">Sale</option>
                    <option value="RENT">Rent</option>
                  </select>
                </div>

                <div>
                  <label>Category</label>
                  <select
                    disabled={onHold}
                    value={formData.propertyCategory}
                    onChange={(e) => setFormData({ ...formData, propertyCategory: e.target.value })}
                  >
                    <option value="RESIDENTIAL">Residential</option>
                    <option value="COMMERCIAL">Commercial</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label>Plan</label>
                  <select
                    disabled={onHold}
                    value={formData.propertyPlan}
                    onChange={(e) => setFormData({ ...formData, propertyPlan: e.target.value })}
                  >
                    <option value="READY">Ready</option>
                    <option value="OFF_PLAN">Off-Plan</option>
                  </select>
                </div>

                <div>
                  <label>Property Type</label>
                  <select
                    disabled={onHold}
                    value={formData.propertyType}
                    onChange={(e) => setFormData({ ...formData, propertyType: e.target.value })}
                  >
                    {availableTypes.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label>Listing Title (English)</label>
                <input
                  disabled={onHold}
                  placeholder="e.g. Upgraded 2 bed in Marina Gate"
                  value={formData.propertyTitle}
                  onChange={(e) => setFormData({ ...formData, propertyTitle: e.target.value })}
                  maxLength={120}
                />
              </div>

              <div>
                <label>Listing Title (Arabic - Optional)</label>
                <input
                  dir="rtl"
                  disabled={onHold}
                  placeholder="عنوان الإعلان بالعربية..."
                  value={formData.propertyTitleAr}
                  onChange={(e) => setFormData({ ...formData, propertyTitleAr: e.target.value })}
                />
              </div>

              <div>
                <label>Description</label>
                <textarea
                  rows={5}
                  disabled={onHold}
                  placeholder="Full description..."
                  value={formData.propertyDescription}
                  onChange={(e) => setFormData({ ...formData, propertyDescription: e.target.value })}
                />
                <DescriptionCounter text={formData.propertyDescription} />
              </div>
            </div>
          )}

          {/* STEP 2: Location */}
          {currentStep === 2 && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Location
              </h2>

              <div>
                <label>Property Location / Building</label>
                <LocationPicker
                  disabled={onHold}
                  value={formData.propertyLocation}
                  locationId={formData.locationId}
                  onChange={({ locationId, propertyLocation }) =>
                    // Doosri jagah chuni → purana unit number us building ka nahi raha
                    // (Change / search / manual par locationId null aata hai — us se unit saaf nahi)
                    setFormData((prev) => ({
                      ...prev, locationId, propertyLocation, propertyLatitude: '', propertyLongitude: '',
                      ...(locationId && lastRealLocationIdRef.current && locationId !== lastRealLocationIdRef.current ? { unitNumber: '' } : {})
                    }))}
                />
              </div>

              {/* Coordinates are filled by the backend from the picked location */}
            </div>
          )}

          {/* STEP 3: Details */}
          {currentStep === 3 && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Property Specifications
              </h2>

              {/* Bedrooms & Bathrooms - only shown when not forbidden */}
              {(getFieldRule('propertyBedrooms') !== 'forbidden' || getFieldRule('propertyBathrooms') !== 'forbidden') && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  {getFieldRule('propertyBedrooms') !== 'forbidden' && (
                    <div>
                      <label>
                        Bedrooms {getFieldRule('propertyBedrooms') === 'required' && <span style={{ color: 'var(--cmp-danger)' }}>*</span>}
                      </label>
                      <select
                        disabled={onHold}
                        value={formData.propertyBedrooms}
                        onChange={(e) => setFormData({ ...formData, propertyBedrooms: e.target.value })}
                      >
                        <option value="">Select bedrooms</option>
                        {['0', '1', '2', '3', '4', '5', '6', '7+'].map((b) => (
                          <option key={b} value={b}>
                            {b === '0' ? 'Studio' : `${b} Bedroom`}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {getFieldRule('propertyBathrooms') !== 'forbidden' && (
                    <div>
                      <label>
                        Bathrooms {getFieldRule('propertyBathrooms') === 'required' && <span style={{ color: 'var(--cmp-danger)' }}>*</span>}
                      </label>
                      <select
                        disabled={onHold}
                        value={formData.propertyBathrooms}
                        onChange={(e) => setFormData({ ...formData, propertyBathrooms: e.target.value })}
                      >
                        <option value="">Select bathrooms</option>
                        {['1', '2', '3', '4', '5', '6+'].map((b) => (
                          <option key={b} value={b}>
                            {b} Bathroom
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Area Size & Unit */}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '14px' }}>
                <div>
                  <label>
                    {getFieldRule('propertyBuiltUpArea') !== 'forbidden' ? 'Plot / Total Area Size' : 'Area Size'}{' '}
                    <span style={{ color: 'var(--cmp-danger)' }}>*</span>
                  </label>
                  <input
                    type="number"
                    disabled={onHold}
                    value={formData.propertyArea}
                    onChange={(e) => setFormData({ ...formData, propertyArea: e.target.value })}
                  />
                  {getFieldRule('propertyBuiltUpArea') !== 'forbidden' && (
                    <p className="faint" style={{ fontSize: '12px', margin: '4px 0 0' }}>
                      Plot / land area size for this property.
                    </p>
                  )}
                </div>
                <div>
                  <label>Unit</label>
                  <select
                    disabled={onHold}
                    value={formData.propertyAreaUnit}
                    onChange={(e) => setFormData({ ...formData, propertyAreaUnit: e.target.value })}
                  >
                    <option value="sqft">sqft</option>
                    <option value="sqm">sqm</option>
                  </select>
                </div>
              </div>

              {/* Built-Up Area (BUA) - rendered when required or optional for the selected property type */}
              {getFieldRule('propertyBuiltUpArea') !== 'forbidden' && (
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '14px' }}>
                  <div>
                    <label>
                      Built-Up Area (BUA){' '}
                      {getFieldRule('propertyBuiltUpArea') === 'required' ? (
                        <span style={{ color: 'var(--cmp-danger)' }}>*</span>
                      ) : (
                        <span className="faint" style={{ fontSize: '12px', fontWeight: 'normal' }}>(Optional)</span>
                      )}
                    </label>
                    <input
                      type="number"
                      disabled={onHold}
                      placeholder="e.g. 3400"
                      value={formData.propertyBuiltUpArea}
                      onChange={(e) => setFormData({ ...formData, propertyBuiltUpArea: e.target.value })}
                    />
                    <p className="faint" style={{ fontSize: '12px', margin: '4px 0 0' }}>
                      Total built-up area across all floors and structures.
                    </p>
                  </div>
                  <div>
                    <label>Unit</label>
                    <input
                      disabled
                      value={formData.propertyAreaUnit || 'sqft'}
                      style={{ background: 'var(--cmp-surface-sunken)', cursor: 'not-allowed' }}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                {getFieldRule('unitNumber') !== 'forbidden' && (
                  <div>
                    <label>
                      Unit Number (Confidential){' '}
                    </label>
                    <UnitNumberInput
                      disabled={onHold}
                      placeholder=""
                      locationId={formData.locationId}
                      value={formData.unitNumber}
                      onChange={(v) => setFormData((prev) => ({ ...prev, unitNumber: v }))}
                    />
                    <p className="faint" style={{ fontSize: '12px', margin: '4px 0 0' }}>
                      Never displayed publicly to buyers.
                    </p>
                  </div>
                )}

                <div>
                  <label>Parking Spaces</label>
                  <input
                    type="number"
                    disabled={onHold}
                    value={formData.parkingSpaces}
                    onChange={(e) => setFormData({ ...formData, parkingSpaces: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                {getFieldRule('furnishingStatus') !== 'forbidden' && (
                  <div>
                    <label>
                      Furnishing Status{' '}
                      {getFieldRule('furnishingStatus') === 'required' && <span style={{ color: 'var(--cmp-danger)' }}>*</span>}
                    </label>
                    <select
                      disabled={onHold}
                      value={formData.furnishingStatus}
                      onChange={(e) => setFormData({ ...formData, furnishingStatus: e.target.value })}
                    >
                      <option value="SEMI">Semi-Furnished</option>
                      <option value="FULL">Fully Furnished</option>
                      <option value="NOT_FURNISHED">Unfurnished</option>
                    </select>
                  </div>
                )}
                <div>
                  <label>Availability</label>
                  <select
                    disabled={onHold}
                    value={formData.availability}
                    onChange={(e) => setFormData({ ...formData, availability: e.target.value })}
                  >
                    <option value="Vacant">Vacant</option>
                    <option value="Tenanted">Tenanted</option>
                    <option value="Owner Occupied">Owner Occupied</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Amenities */}
          {currentStep === 4 && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Amenities & Features
              </h2>
              <div className="row" style={{ gap: '8px', flexWrap: 'wrap' }}>
                {availableAmenities.map((am) => {
                  const isActive = formData.propertyAmenities.includes(am);
                  return (
                    <button
                      key={am}
                      type="button"
                      disabled={onHold}
                      className={`chip ${isActive ? 'active' : ''}`}
                      onClick={() => handleToggleAmenity(am)}
                    >
                      {isActive && <Check size={12} />}
                      <span>{am}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 5: Price */}
          {currentStep === 5 && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Price & Compliance
              </h2>

              <div>
                <label>Asking Price (AED)</label>
                <input
                  type="number"
                  disabled={onHold}
                  value={formData.propertyPrice}
                  onChange={(e) => setFormData({ ...formData, propertyPrice: e.target.value })}
                />
              </div>

              {formData.listingPurpose === 'RENT' && (
                <div>
                  <label>Rental Period</label>
                  <select
                    disabled={onHold}
                    value={formData.rentalPeriod}
                    onChange={(e) => setFormData({ ...formData, rentalPeriod: e.target.value })}
                  >
                    <option value="PER_YEAR">Per Year</option>
                    <option value="PER_MONTH">Per Month</option>
                    <option value="PER_WEEK">Per Week</option>
                    <option value="PER_DAY">Per Day</option>
                  </select>
                </div>
              )}

              <div>
                <label>Trakheesi / DLD Permit Number</label>
                <input
                  disabled={onHold}
                  value={formData.permitNumber}
                  onChange={(e) => setFormData({ ...formData, permitNumber: e.target.value })}
                />
              </div>
            </div>
          )}

          {/* STEP 6: Media */}
          {currentStep === 6 && (
            <div style={{ display: 'grid', gap: '22px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Photos & Documents
              </h2>

              {/* Photos */}
              <div>
                <label>Property Photos ({formData.propertyImages.length} uploaded)</label>
                {!onHold && (
                  <label
                    style={{
                      display: 'block',
                      padding: '28px 16px',
                      border: '2px dashed var(--cmp-border)',
                      borderRadius: '10px',
                      textAlign: 'center',
                      background: 'var(--cmp-surface-sunken)',
                      cursor: uploadingImage ? 'wait' : 'pointer'
                    }}
                  >
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      disabled={uploadingImage || filesLocked}
                      onChange={handleImageUpload}
                    />
                    {uploadingImage ? (
                      <div className="row" style={{ justifyContent: 'center', gap: '8px' }}>
                        <Loader2 size={20} className="spin" style={{ color: 'var(--cmp-brand)' }} />
                        <span>Uploading photos to Cloudinary...</span>
                      </div>
                    ) : (
                      <>
                        <ImageIcon size={28} style={{ color: 'var(--cmp-brand)', margin: '0 auto 6px', display: 'block' }} />
                        <span style={{ fontWeight: 600, fontSize: '13.5px' }}>Click to add more photos</span>
                      </>
                    )}
                  </label>
                )}

                {/* Grid */}
                {formData.propertyImages.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))',
                      gap: '10px',
                      marginTop: '12px'
                    }}
                  >
                    {formData.propertyImages.map((img, idx) => (
                      <div
                        key={idx}
                        style={{
                          position: 'relative',
                          aspectRatio: '4 / 3',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          border: idx === 0 ? '2px solid var(--cmp-brand)' : '1px solid var(--cmp-border)'
                        }}
                      >
                        <img src={img.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        {idx === 0 && (
                          <span
                            style={{
                              position: 'absolute',
                              top: '4px',
                              left: '4px',
                              background: 'var(--cmp-brand)',
                              color: '#FFF',
                              fontSize: '9px',
                              fontWeight: 800,
                              padding: '2px 5px',
                              borderRadius: '4px'
                            }}
                          >
                            COVER
                          </span>
                        )}
                        {!onHold && (
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(idx)}
                            disabled={uploadingImage || filesLocked}
                            style={{
                              position: 'absolute',
                              top: '4px',
                              right: '4px',
                              width: '20px',
                              height: '20px',
                              borderRadius: '50%',
                              background: 'rgba(0,0,0,0.65)',
                              color: '#FFF',
                              border: 'none',
                              cursor: 'pointer',
                              display: 'grid',
                              placeItems: 'center'
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Documents */}
              <div>
                <label>Compliance Documents</label>
                <div style={{ display: 'grid', gap: '8px', marginTop: '6px' }}>
                  {documentList.map((doc) => {
                    const uploaded = formData.documents[doc.key];
                    const isUploading = uploadingDocKeys.has(doc.key);

                    return (
                      <div
                        key={doc.key}
                        className="card"
                        style={{
                          padding: '12px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          background: uploaded ? 'var(--cmp-surface)' : 'var(--cmp-surface-sunken)'
                        }}
                      >
                        <div className="row" style={{ gap: '10px' }}>
                          <FileText size={18} style={{ color: uploaded ? 'var(--cmp-brand)' : 'var(--cmp-text-faint)' }} />
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600 }}>
                              {doc.label} {doc.required && <span style={{ color: 'var(--cmp-danger)' }}>*</span>}
                            </div>
                            {uploaded ? (
                              <a
                                href={uploaded.url}
                                target="_blank"
                                rel="noreferrer"
                                className="row"
                                style={{ gap: '4px', fontSize: '12px', color: 'var(--cmp-brand)' }}
                              >
                                <span>{uploaded.fileName || 'View file'}</span>
                                <ExternalLink size={11} />
                              </a>
                            ) : (
                              <span className="faint" style={{ fontSize: '12px' }}>Not uploaded</span>
                            )}
                          </div>
                        </div>

                        {!onHold && (
                          <div>
                            {uploaded ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ color: 'var(--cmp-danger)' }}
                                onClick={() => handleRemoveDoc(doc.key)}
                                disabled={isUploading || filesLocked}
                              >
                                <Trash2 size={14} />
                              </button>
                            ) : (
                              <label className="btn btn-outline btn-sm" style={{ cursor: isUploading ? 'wait' : 'pointer', margin: 0 }}>
                                <input
                                  type="file"
                                  accept=".pdf,image/jpeg,image/png"
                                  style={{ display: 'none' }}
                                  disabled={isUploading || filesLocked}
                                  onChange={(e) => handleDocUpload(doc.key, e)}
                                />
                                {isUploading ? <Loader2 size={12} className="spin" /> : <Upload size={12} />}
                                <span>Upload</span>
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 7: Review & Compliance */}
          {currentStep === 7 && (
            <div style={{ display: 'grid', gap: '18px' }}>
              <h2 style={{ fontSize: '18px', borderBottom: '1px solid var(--cmp-border)', paddingBottom: '12px', margin: 0 }}>
                Review & Submission Status
              </h2>

              {submitIssues.length > 0 ? (
                <div
                  className="card"
                  style={{
                    padding: '16px',
                    background: 'var(--cmp-danger-subtle)',
                    border: '1px solid var(--cmp-danger)'
                  }}
                >
                  <div className="row" style={{ gap: '8px', color: 'var(--cmp-danger)', fontWeight: 700, marginBottom: '8px' }}>
                    <AlertTriangle size={18} />
                    <span>Compliance issues required before publishing:</span>
                  </div>
                  <ul style={{ margin: 0, paddingLeft: '20px', display: 'grid', gap: '6px', fontSize: '13px', color: 'var(--cmp-danger)' }}>
                    {submitIssues.map((issue, idx) => (
                      <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>{issue.message}</span>
                        {issue.step && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '2px 8px', fontSize: '12px', color: 'var(--cmp-danger)', textDecoration: 'underline' }}
                            onClick={() => setCurrentStep(issue.step)}
                          >
                            Fix in Step {issue.step}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div
                  className="card"
                  style={{
                    padding: '14px 18px',
                    background: 'var(--cmp-brand-subtle)',
                    border: '1px solid var(--cmp-brand)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px'
                  }}
                >
                  <ShieldCheck size={20} style={{ color: 'var(--cmp-brand)' }} />
                  <div>
                    <strong style={{ fontSize: '14px', color: 'var(--cmp-brand)' }}>Ready to go live!</strong>
                    <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--cmp-text-muted)' }}>
                      All requirements met.
                    </p>
                  </div>
                </div>
              )}

              {/* Summary Card */}
              <div className="card" style={{ padding: '16px', background: 'var(--cmp-surface-sunken)' }}>
                <strong>{formData.propertyTitle}</strong>
                <p className="muted" style={{ margin: '4px 0 0', fontSize: '13px' }}>
                  {formData.propertyLocation}
                  {formData.propertyBedrooms && getFieldRule('propertyBedrooms') !== 'forbidden' ? ` · ${formData.propertyBedrooms === '0' ? 'Studio' : `${formData.propertyBedrooms} Beds`}` : ''}
                  {formData.propertyArea ? ` · Area: ${formData.propertyArea} ${formData.propertyAreaUnit}` : ''}
                  {formData.propertyBuiltUpArea && getFieldRule('propertyBuiltUpArea') !== 'forbidden' ? ` · BUA: ${formData.propertyBuiltUpArea} ${formData.propertyAreaUnit}` : ''}
                </p>
                <p style={{ margin: '8px 0 0', fontWeight: 800, color: 'var(--cmp-brand)', fontSize: '16px' }}>
                  AED {Number(formData.propertyPrice || 0).toLocaleString('en-US')}
                </p>
              </div>
            </div>
          )}

          {/* Step Navigation Footer */}
          <div
            className="row form-actions"
            style={{
              justifyContent: 'space-between',
              marginTop: '28px',
              paddingTop: '18px',
              borderTop: '1px solid var(--cmp-border)'
            }}
          >
            <button
              type="button"
              className="btn btn-ghost"
              disabled={currentStep === 1}
              onClick={() => setCurrentStep((prev) => Math.max(1, prev - 1))}
            >
              <ArrowLeft size={15} />
              <span>Back</span>
            </button>

            {currentStep < 7 ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={isSaving || isUploading}
                onClick={handleSaveAndContinue}
              >
                {isSaving ? <Loader2 size={15} className="spin" /> : null}
                <span>Next step</span>
                <ArrowRight size={15} />
              </button>
            ) : (
              <div className="row" style={{ gap: '8px', alignItems: 'center' }}>
                {!onHold && canActions.submit && (
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={isSaving || isUploading || submitIssues.length > 0}
                    onClick={handleSubmit}
                  >
                    <Check size={16} />
                    <span>Submit for approval</span>
                  </button>
                )}
                {!onHold && listingData?.status === 'PENDING_APPROVAL' && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isSaving || isUploading}
                    onClick={handleSaveChanges}
                  >
                    {isSaving ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                    <span>Save changes (stays in review)</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reject Modal */}
      {rejectModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,0,0,0.5)',
            display: 'grid',
            placeItems: 'center',
            padding: '16px'
          }}
        >
          <div className="card" style={{ maxWidth: '460px', width: '100%', padding: '24px' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '18px' }}>Reject listing</h3>
            <p className="muted" style={{ margin: '0 0 16px', fontSize: '13.5px' }}>
              State the reason this listing is rejected:
            </p>
            <textarea
              rows={4}
              placeholder="e.g. Please update photos and attach signed Form A..."
              value={rejectModal.reason}
              onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
              style={{ width: '100%', marginBottom: '16px' }}
            />
            <div className="row" style={{ justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setRejectModal({ isOpen: false, reason: '' })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: 'var(--cmp-danger)', color: '#FFF' }}
                onClick={handleConfirmReject}
              >
                Reject Listing
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
