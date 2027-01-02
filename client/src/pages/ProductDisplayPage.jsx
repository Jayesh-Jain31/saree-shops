import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import BackButton from '../components/BackButton';
import ProductQA from '../components/ProductQA';
import YouMayAlsoLike from '../components/YouMayAlsoLike';
import RecentlyViewed from '../components/RecentlyViewed';
import SummaryApi from '../common/SummaryApi';
import Axios from '../utils/Axios';
import AxiosToastError from '../utils/AxiosToastError';
import { FaAngleRight, FaAngleLeft, FaXmark, FaExpand } from 'react-icons/fa6';
import { FaHeart, FaRegHeart, FaWhatsapp, FaLink, FaShareAlt, FaBolt, FaMapMarkerAlt, FaCheckCircle, FaTimesCircle, FaStar, FaRegStar, FaCommentDots, FaChevronDown, FaChevronUp, FaLock, FaPlay } from 'react-icons/fa';
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees';
import { pricewithDiscount } from '../utils/PriceWithDiscount';
import AddToCartButton from '../components/AddToCartButton';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';
import { useGlobalContext } from '../provider/GlobalProvider';
import { COD_FEE, useMagicCheckout } from '../hooks/useMagicCheckout';

const CollapsibleSection = ({ title, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-gray-100 last:border-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full min-h-12 flex items-center justify-between py-3.5 text-left focus:outline-none focus:ring-2 focus:ring-[#789575] rounded-lg"
      >
        <span className="text-sm font-semibold text-[#2f4230]">{title}</span>
        {open ? <FaChevronUp size={12} className="text-gray-400" /> : <FaChevronDown size={12} className="text-gray-400" />}
      </button>
      {open && (
        <div className="pb-4">
          {children}
        </div>
      )}
    </div>
  );
};

const formatDetailLabel = (key) => String(key)
  .replace(/[_-]+/g, ' ')
  .replace(/\b\w/g, (letter) => letter.toUpperCase())
  .trim();

const ProductDescriptionTabs = ({ data }) => {
  const details = data?.more_details && typeof data.more_details === 'object' ? data.more_details : {};
  const categoryName = data?.category?.name || data?.categoryName || '';
  const subCategoryName = data?.subCategory?.name || data?.subcategory?.name || data?.subCategoryName || '';
  const rows = [
    categoryName ? ['Collection', categoryName] : null,
    subCategoryName ? ['Style', subCategoryName] : null,
    data?.unit && !/^\d+$/.test(String(data.unit).trim()) ? ['Product type', data.unit] : null,
    ...Object.entries(details)
      .filter(([key, value]) => value !== null && value !== undefined && String(key).trim().length > 2 && String(value).trim().length > 2)
      .map(([key, value]) => [formatDetailLabel(key), String(value)]),
  ].filter(Boolean);

  if (!rows.length) {
    return (
      <div className="py-5">
        <p className="text-sm font-semibold text-stone-900">Product specifications</p>
        <p className="text-sm text-stone-600 leading-relaxed mt-1">
          Fabric, saree length, blouse-piece and close-up details are available on request. Please message us on WhatsApp before ordering if you would like us to confirm any detail for this piece.
        </p>
      </div>
    );
  }

  return (
    <dl className="py-2">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[minmax(110px,0.42fr)_1fr] gap-4 py-3 border-b border-stone-100 last:border-0">
          <dt className="text-sm font-medium text-stone-500">{label}</dt>
          <dd className="text-sm font-medium text-stone-800 leading-relaxed">{value}</dd>
        </div>
      ))}
    </dl>
  );
};

const addToRecentlyViewed = (product) => {
  try {
    const stored = JSON.parse(localStorage.getItem('recentlyViewed') || '[]');
    const filtered = stored.filter(p => p._id !== product._id);
    filtered.unshift({
      _id: product._id,
      name: product.name,
      image: product.image?.[0],
      price: product.price,
      discount: product.discount,
      unit: product.unit,
    });
    localStorage.setItem('recentlyViewed', JSON.stringify(filtered.slice(0, 10)));
  } catch (e) {}
};

const ProductDisplayPage = () => {
  const params = useParams();
  const productId = params?.product?.split('-')?.slice(-1)[0];
  const [data, setData] = useState({ name: '', image: [] });
  const [image, setImage] = useState(0);
  const [galleryMedia, setGalleryMedia] = useState('image');
  const [galleryOverride, setGalleryOverride] = useState(false); // browse gallery without deselecting variant
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const imageContainer = useRef();
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const lastTap = useRef(0);
  const lastTouches = useRef(null);
  const isPinching = useRef(false);
  const panStart = useRef(null);
  const user = useSelector(state => state?.user);
  const [wishlisted, setWishlisted] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [notifyRequested, setNotifyRequested] = useState(false);
  const [buyNowLoading, setBuyNowLoading] = useState(false);
  const touchStartX = useRef(null);
  const navigate = useNavigate();
  const { fetchCartItem } = useGlobalContext();
  const { openMagicCheckout } = useMagicCheckout();
  const cartItems = useSelector(state => state.cartItem.cart);
  
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(null);
  const variants = data?.variants || [];
  const selectedVariant = selectedVariantIndex !== null ? variants[selectedVariantIndex] : null;

  const [ratingDist, setRatingDist] = useState({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewSort, setReviewSort] = useState('recent');
  const [pincode, setPincode] = useState('');
  const [pincodeResult, setPincodeResult] = useState(null);
  const [checkingPincode, setCheckingPincode] = useState(false);
  const siteSettings = useSelector(state => state.site.settings);
  const outsideDeliveryTime = siteSettings?.outside_delivery_time || '3-4 days';

  const variantImageShown = !galleryOverride && selectedVariant?.image ? selectedVariant.image : null;
  const mainImageSrc = variantImageShown || (data?.image?.[image] || null);
  const showingVideo = galleryMedia === 'video' && Boolean(data?.video) && !variantImageShown;

  const isValidProductId = /^[a-f\d]{24}$/i.test(productId || '');

  const fetchProductDetails = async () => {
    if (!isValidProductId) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setNotFound(false);
    try {
      const response = await Axios({
        ...SummaryApi.getProductDetails,
        data: { productId }
      });
      if (response.data.success && response.data.data) {
        setData(response.data.data);
        addToRecentlyViewed(response.data.data);
      } else {
        setNotFound(true);
      }
    } catch (error) {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  const fetchReviewDist = async () => {
    setReviewsLoading(true);
    try {
      const res = await Axios({
        ...SummaryApi.getProductReviews,
        data: { productId }
      });
      if (res.data.success) {
        const list = res.data.data?.reviews || [];
        const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        list.forEach(r => {
          const star = Math.round(r.rating);
          if (star >= 1 && star <= 5) dist[star]++;
        });
        setRatingDist(dist);
        setReviews(list);
      }
    } catch {}
    finally { setReviewsLoading(false); }
  };

  const checkWishlist = async () => {
    try {
      const res = await Axios({ ...SummaryApi.getWishlist });
      if (res.data.success) setWishlisted(res.data.data.some(w => w.productId?._id === productId));
    } catch (e) {}
  };

  useEffect(() => {
    setSelectedVariantIndex(null);
    setImage(0);
    setGalleryMedia('image');
    setRatingDist({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    setReviews([]);
    setData({ name: '', image: [] });
    setNotFound(false);
    fetchProductDetails();
    if (/^[a-f\d]{24}$/i.test(productId || '')) fetchReviewDist();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [params]);

  useEffect(() => { if (user?._id) checkWishlist(); }, [user?._id, productId]);

  // Auto-select first in-stock variant when product data loads
  useEffect(() => {
    if (data?.variants && data.variants.length > 0) {
      const firstInStock = data.variants.findIndex(v => (v.stock ?? data.stock ?? 0) > 0);
      setSelectedVariantIndex(firstInStock >= 0 ? firstInStock : 0);
      setGalleryOverride(false);
    } else {
      setSelectedVariantIndex(null);
    }
  }, [data?.variants]);

  useEffect(() => {
    if (!data?.image || data.image.length <= 1 || galleryMedia === 'video' || variantImageShown) return;
    const iv = setInterval(() => setImage(prev => (prev + 1) % data.image.length), 4500);
    return () => clearInterval(iv);
  }, [data?.image, galleryMedia, variantImageShown]);

  useEffect(() => {
    if (data?._id) setNotifyRequested(!!localStorage.getItem(`notify_stock_${data._id}`));
  }, [data?._id]);

  const handleCheckPincode = async () => {
    const cleaned = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(cleaned)) {
      toast.error('Enter a valid 6-digit PIN code');
      return;
    }
    setCheckingPincode(true);
    try {
      const res = await Axios({
        ...SummaryApi.checkPincode,
        data: { pincode: cleaned }
      });
      if (res.data.success) {
        setPincodeResult(res.data.data);
      } else {
        toast.error(res.data.message || 'Pincode not serviceable');
        setPincodeResult(null);
      }
    } catch (error) {
      AxiosToastError(error);
    } finally {
      setCheckingPincode(false);
    }
  };

  const handleShare = (platform) => {
    const url = window.location.href;
    if (platform === 'whatsapp') {
      window.open(`https://wa.me/?text=${encodeURIComponent(url)}`, '_blank');
    } else if (platform === 'copy') {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(url).then(() => toast.success('Link copied!')).catch(() => toast(url));
      } else toast(url);
    }
    setShowShareMenu(false);
  };

  const toggleWishlist = async () => {
    if (!user?._id) {
      toast.error('Please login to add to wishlist');
      navigate(`/login?return=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    try {
      const res = await Axios({
        ...SummaryApi.toggleWishlist,
        data: { productId }
      });
      if (res.data.success) {
        setWishlisted(typeof res.data.data?.added === 'boolean' ? res.data.data.added : !wishlisted);
        toast.success(res.data.message || (wishlisted ? 'Removed from wishlist' : 'Added to wishlist'));
      }
    } catch (error) {
      AxiosToastError(error);
    }
  };

  const basePrice = selectedVariant ? (selectedVariant.price ?? data?.price) : data?.price;
  const displayPrice = pricewithDiscount(basePrice, data?.discount);
  const displayStock = selectedVariant ? (selectedVariant.stock ?? data?.stock ?? 0) : (data?.stock ?? 0);
  const showDiscount = data?.discount > 0 && data?.discount <= 70 && Number(basePrice || 0) > Number(displayPrice || 0);
  const displayUnit = data?.unit && !/^\d+$/.test(String(data.unit).trim()) ? data.unit : 'Premium festive & occasion edit';
  const categoryLabel = (Array.isArray(data?.category) ? data.category[0]?.name : data?.category?.name) || (Array.isArray(data?.subCategory) ? data.subCategory[0]?.name : data?.subCategory?.name) || displayUnit;
  const detailEntries = data?.more_details && typeof data.more_details === 'object' ? Object.entries(data.more_details) : [];
  const blouseDetail = detailEntries.find(([key, value]) => /blouse/i.test(key) && String(value || '').trim().length > 2)?.[1];
  const saveAmount = showDiscount ? Math.max(0, Number(basePrice || 0) - Number(displayPrice || 0)) : 0;
  const totalReviews = reviews.length;
  useEffect(() => {
    if (!data?.name) return;
    const previousTitle = document.title;
    document.title = `${data.name} | Akshara Collection`;
    return () => { document.title = previousTitle; };
  }, [data?.name]);

  const whatsappNumber = String(siteSettings?.whatsapp_number || '').replace(/\D/g, '');
  const whatsappProductUrl = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello Akshara Collection, I want details about ${data?.name || 'this saree'} (${DisplayPriceInRupees(displayPrice)}). ${window.location.href}`)}`
    : '';
  const handleBuyNow = async () => {
    if (!user?._id) {
      toast.error('Please login to buy this saree');
      navigate(`/login?return=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    try {
      setBuyNowLoading(true);
      const variantName = selectedVariant?.name || '';
      const alreadyInCart = cartItems.some(item => item.productId?._id === data?._id && (item.variant?.name || '') === variantName);
      if (!alreadyInCart) {
        const payload = { productId: data?._id };
        if (variantName) payload.variant = { name: variantName, price: selectedVariant?.price ?? null, image: selectedVariant?.image || '' };
        const response = await Axios({ ...SummaryApi.addTocart, data: payload });
        if (!response.data.success) throw new Error(response.data.message || 'Unable to add this saree');
        if (fetchCartItem) await fetchCartItem();
      }
      await openMagicCheckout();
    } catch (error) {
      AxiosToastError(error);
    } finally {
      setBuyNowLoading(false);
    }
  };
  const moveGallery = (direction) => {
    if (!data?.image?.length || variantImageShown || showingVideo) return;
    setImage(prev => (prev + direction + data.image.length) % data.image.length);
  };
  const sortedReviews = [...reviews].sort((a, b) => {
    if (reviewSort === 'highest') return (b.rating || 0) - (a.rating || 0);
    if (reviewSort === 'lowest') return (a.rating || 0) - (b.rating || 0);
    return new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0);
  });

  if (notFound && !loading) {
    return (
      <section className="ak-page min-h-[70vh] flex items-center justify-center px-4 py-16">
        <div className="ak-card max-w-xl w-full text-center px-6 py-12 sm:px-10">
          <p className="ak-eyebrow">Akshara Collection</p>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-stone-950 mt-3">Saree not found</h1>
          <p className="text-sm sm:text-base text-stone-600 leading-relaxed mt-4">This saree link may be incorrect, or the piece may no longer be available.</p>
          <div className="flex flex-wrap justify-center gap-3 mt-7">
            <Link to="/categories" className="ak-btn-primary px-6 py-3 text-sm">Explore Categories</Link>
            <Link to="/" className="rounded-full border border-amber-200 bg-white px-6 py-3 text-sm font-bold text-stone-800">Go Home</Link>
          </div>
        </div>
      </section>
    );
  }

  if (loading && !data?._id) {
    return (
      <div className="ak-page min-h-screen px-0 lg:px-8 lg:py-8">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-0 lg:gap-8 animate-pulse">
          <div className="h-[66svh] lg:h-[720px] lg:rounded-[2.5rem] bg-[#E5E8CE] border border-[#789575]/20" />
          <div className="space-y-4 px-5 py-8 lg:pt-4 -mt-10 lg:mt-0 rounded-t-[2.5rem] lg:rounded-[2.5rem] bg-[#f7f8ec] relative">
            <div className="h-4 w-36 rounded-full bg-[#E5E8CE]" />
            <div className="h-14 w-4/5 rounded-2xl bg-[#E5E8CE]" />
            <div className="h-5 w-2/5 rounded-full bg-[#d3dab8]" />
            <div className="h-52 rounded-[1.75rem] bg-white border border-[#789575]/20" />
            <div className="h-14 rounded-full bg-[#2f4230]/20" />
            <p className="text-sm text-stone-500">Loading your saree…</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans bg-[#f7f8ec] bg-[radial-gradient(circle_at_top_left,rgba(229,232,206,0.35),transparent_34rem),linear-gradient(to_bottom,#f7f8ec,#f7f8ec_42%,#E5E8CE)] pb-32 lg:pb-16 overflow-x-clip">
      <div className="max-w-7xl mx-auto px-0 lg:px-8 lg:pt-7">
        <div className="hidden lg:flex items-center justify-between gap-4">
          <BackButton />
          <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-2 text-xs font-medium text-stone-500">
            <Link to="/" className="hover:text-[#4f6b4e]">Home</Link>
            <span aria-hidden="true">/</span>
            <Link to="/categories" className="hover:text-[#4f6b4e]">Collections</Link>
            <span aria-hidden="true">/</span>
            <span className="max-w-[42vw] sm:max-w-[260px] truncate text-stone-800">{data?.name}</span>
          </nav>
        </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(400px,0.95fr)] gap-0 lg:gap-10 xl:gap-14 lg:mt-5 items-start">
        
        {/* ============ LEFT: CINEMATIC MEDIA ============ */}
        <div className="relative lg:sticky lg:top-24">
          <div className="absolute left-4 top-4 z-30 lg:hidden [&_button]:!bg-white/25 [&_button]:!text-white [&_button]:backdrop-blur-md [&_button]:border [&_button]:border-white/40 [&_a]:!bg-white/25 [&_a]:!text-white [&_a]:backdrop-blur-md">
            <BackButton />
          </div>
          <div
            className="relative h-[66svh] min-h-[520px] max-h-[760px] lg:h-[calc(100vh-8rem)] lg:min-h-[620px] lg:max-h-[820px] overflow-hidden bg-[#2f4230] shadow-[0_28px_80px_rgba(47,66,48,0.20)] lg:rounded-[2.5rem] lg:border lg:border-[#789575]/25 group touch-pan-y"
            onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touchStartX.current === null) return;
              const distance = e.changedTouches[0].clientX - touchStartX.current;
              if (Math.abs(distance) > 45) moveGallery(distance < 0 ? 1 : -1);
              touchStartX.current = null;
            }}
          >
            {showingVideo ? (
              <video
                key={data.video}
                src={data.video}
                poster={data.videoPoster || data.image?.[0] || undefined}
                className="absolute inset-0 w-full h-full object-cover bg-[#1e2d20]"
                controls
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                aria-label={`${data?.name || 'Product'} video`}
              />
            ) : mainImageSrc ? (
              <img 
                src={mainImageSrc} 
                alt={selectedVariant?.name || data?.name || ''} 
                className="absolute inset-0 w-full h-full object-cover cursor-zoom-in transition-transform duration-700 motion-safe:group-hover:scale-[1.03]"
                onClick={() => setLightboxOpen(true)}
              />
            ) : (
              <div className="absolute inset-0 w-full h-full bg-[#E5E8CE] flex items-center justify-center text-[#4f6b4e]">
                <span className="text-sm">Image unavailable</span>
              </div>
            )}
            
            <div className="absolute top-5 left-1/2 -translate-x-1/2 z-10 text-center text-white pointer-events-none drop-shadow">
              <p className="font-serif tracking-[0.22em] text-sm sm:text-base">AKSHARA</p>
              <p className="text-[9px] tracking-[0.34em] uppercase mt-0.5">Collection</p>
            </div>
            {selectedVariant && (
              <div className="absolute left-4 top-20 lg:top-6 bg-white/25 backdrop-blur-md text-white text-xs font-semibold px-3.5 py-2 rounded-full shadow-lg border border-white/35 z-10">
                {selectedVariant.name || 'Selected option'}
              </div>
            )}

            <button 
              onClick={toggleWishlist}
              aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              aria-pressed={wishlisted}
              className="absolute top-[4.25rem] right-4 w-11 h-11 rounded-full bg-white/25 backdrop-blur-md shadow-md flex items-center justify-center hover:scale-105 active:scale-95 transition border border-white/40 z-20 focus:outline-none focus:ring-2 focus:ring-white"
            >
              {wishlisted ? <FaHeart className="text-[#E5E8CE] text-lg" /> : <FaRegHeart className="text-white text-lg" />}
            </button>

            <div className="absolute top-4 right-4 z-30">
              <button 
                onClick={() => setShowShareMenu(!showShareMenu)}
                className="w-11 h-11 rounded-full bg-white/25 backdrop-blur-md shadow-md flex items-center justify-center hover:scale-105 active:scale-95 transition border border-white/40 focus:outline-none focus:ring-2 focus:ring-white" aria-label="Share this saree"
              >
                <FaShareAlt className="text-white text-sm" />
              </button>
              {showShareMenu && (
                <div className="absolute top-12 right-0 bg-[#f7f8ec] rounded-2xl shadow-2xl border border-[#789575]/25 p-1.5 min-w-[150px] z-30">
                  <button onClick={() => handleShare('whatsapp')} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[#E5E8CE] rounded-lg text-sm text-[#2f4230] transition-colors">
                    <FaWhatsapp className="text-green-500" /> WhatsApp
                  </button>
                  <button onClick={() => handleShare('copy')} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-[#E5E8CE] rounded-lg text-sm text-[#2f4230] transition-colors">
                    <FaLink className="text-blue-500" /> Copy Link
                  </button>
                </div>
              )}
            </div>

            {showingVideo ? (
              <div className="absolute bottom-24 lg:bottom-6 left-4 bg-[#1e2d20]/70 backdrop-blur-md text-white text-xs font-semibold pl-3 pr-3.5 py-2 rounded-full shadow-lg flex items-center gap-1.5 border border-white/25 pointer-events-none z-10">
                <FaPlay className="text-[10px]" /> Product video
              </div>
            ) : (
              <button 
                onClick={() => setLightboxOpen(true)} 
                className="absolute bottom-24 lg:bottom-6 left-4 min-h-11 bg-white/20 backdrop-blur-md text-white text-xs font-semibold pl-3 pr-3.5 py-2 rounded-full shadow-lg flex items-center gap-1.5 hover:bg-white/30 active:scale-95 transition border border-white/35 z-10 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <FaExpand className="text-xs" /> View full image
              </button>
            )}

            {!showingVideo && !variantImageShown && data?.image?.length > 1 && (
              <>
                <button onClick={() => moveGallery(-1)} aria-label="Previous image" className="hidden lg:flex absolute left-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/25 backdrop-blur-md shadow-lg border border-white/40 items-center justify-center text-white hover:scale-105 active:scale-95 transition focus:outline-none focus:ring-2 focus:ring-white"><FaAngleLeft /></button>
                <button onClick={() => moveGallery(1)} aria-label="Next image" className="hidden lg:flex absolute right-24 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/25 backdrop-blur-md shadow-lg border border-white/40 items-center justify-center text-white hover:scale-105 active:scale-95 transition focus:outline-none focus:ring-2 focus:ring-white"><FaAngleRight /></button>
                <span className="absolute bottom-[9.25rem] lg:bottom-16 left-1/2 -translate-x-1/2 z-10 bg-[#1e2d20]/55 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full backdrop-blur">{image + 1} / {data.image.length}</span>
              </>
            )}
            {!showingVideo && !variantImageShown && data?.image?.length > 1 && (
              <div className="absolute bottom-28 lg:bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 z-10 pointer-events-none">
                <div className="flex gap-1.5">
                  {data?.image?.map((_, i) => (
                    <div key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === image ? 'bg-[#E5E8CE] w-5' : 'bg-white/55 w-1.5'}`} />
                  ))}
                </div>
                <span className="text-[11px] font-medium tracking-wide text-white drop-shadow">Swipe to view drape</span>
              </div>
            )}
          </div>

          {(data?.video || data?.image?.length > 1) && (
            <div className="absolute right-4 top-32 bottom-36 lg:bottom-24 z-20">
              <div ref={imageContainer} className="flex h-full flex-col gap-2.5 overflow-y-auto pr-0.5 scroll-smooth no-scrollbar" aria-label="Product gallery thumbnails">
                {data?.video && (
                  <button
                    type="button"
                    onClick={() => {
                      setGalleryOverride(true);
                      setGalleryMedia('video');
                    }}
                    aria-label="Play product video"
                    aria-pressed={showingVideo}
                    className={`relative w-14 h-[4.5rem] lg:w-16 lg:h-20 rounded-xl overflow-hidden border-2 transition flex-shrink-0 bg-[#1e2d20] shadow-lg focus:outline-none focus:ring-2 focus:ring-white ${showingVideo ? 'border-[#E5E8CE] ring-2 ring-[#789575]' : 'border-white/70 opacity-90 hover:opacity-100'}`}
                  >
                    {data.videoPoster || data.image?.[0] ? (
                      <img src={data.videoPoster || data.image[0]} alt="Product video" className="w-full h-full object-cover" />
                    ) : (
                      <video src={data.video} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                    )}
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#1e2d20]/35 text-white">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#4f6b4e] shadow-lg"><FaPlay className="ml-0.5 text-xs" /></span>
                      <span className="text-[10px] font-bold tracking-wide">VIDEO</span>
                    </span>
                  </button>
                )}
                {data?.image?.map((img, index) => (
                  <button
                    key={index}
                    onClick={() => {
                      setGalleryOverride(true);
                      setGalleryMedia('image');
                      setImage(index);
                    }}
                    className={`w-14 h-[4.5rem] lg:w-16 lg:h-20 rounded-xl overflow-hidden border-2 transition flex-shrink-0 bg-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white ${!showingVideo && !variantImageShown && index === image ? 'border-[#E5E8CE] ring-2 ring-[#789575]' : 'border-white/70 opacity-90 hover:opacity-100'}`}
                  >
                    <img src={img} alt={`${data?.name || 'Saree'} view ${index + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {variantImageShown && (
            <button
              type="button"
              onClick={() => { setGalleryMedia('image'); setGalleryOverride(true); }}
              className="absolute left-4 bottom-36 lg:bottom-20 z-20 min-h-11 rounded-full bg-white/25 backdrop-blur-md border border-white/40 px-4 text-xs font-semibold text-white shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
            >
              View all images
            </button>
          )}

        </div>

        {/* ============ RIGHT: CURVED PRODUCT SHEET ============ */}
        <div className="relative z-20 -mt-12 lg:mt-0 space-y-5 rounded-t-[2.75rem] lg:rounded-[2.5rem] bg-[#f7f8ec] px-5 pt-8 pb-8 sm:px-8 lg:p-9 shadow-[0_-18px_55px_rgba(47,66,48,0.14)] lg:shadow-[0_24px_70px_rgba(47,66,48,0.12)] lg:border lg:border-[#789575]/20">
          <div className="mx-auto -mt-4 mb-1 h-1.5 w-14 rounded-full bg-[#789575]/35 lg:hidden" aria-hidden="true" />
          <p className="text-[11px] font-semibold tracking-[0.28em] uppercase text-[#4f6b4e]">
            — {categoryLabel} Edit —
          </p>

          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#2f4230] leading-[1.05] tracking-tight">{data?.name}</h1>

          <p className="text-sm sm:text-base text-stone-500 -mt-2 leading-relaxed">
            {displayUnit} · Curated by Akshara Collection for festive and occasion dressing.
          </p>
          <div className="h-px bg-gradient-to-r from-[#c9a86a] via-[#789575]/50 to-transparent" />

          <div className="flex items-center gap-4 flex-wrap">
            {data?.avgRating > 0 && (
              <button 
                onClick={() => document.getElementById('reviews-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} 
                className="flex items-center gap-2 group"
              >
                <span className="text-lg font-bold text-gray-800">{Number(data?.avgRating).toFixed(1)}</span>
                <div className="flex text-amber-400">
                  {[1, 2, 3, 4, 5].map(s => (
                    s <= Math.round(data?.avgRating || 0) ? <FaStar key={s} className="text-sm" /> : <FaRegStar key={s} className="text-sm" />
                  ))}
                </div>
                <span className="text-sm text-gray-500 group-hover:text-[#2f4230] transition-colors">
                  ({data?.reviewCount || totalReviews} customer rating{(data?.reviewCount || totalReviews) !== 1 ? 's' : ''})
                </span>
              </button>
            )}
          </div>

          <section aria-label="Price">
            <div className="flex items-end gap-3 flex-wrap mt-2">
              <span className="font-serif text-4xl sm:text-5xl font-semibold text-[#2f4230]">{DisplayPriceInRupees(displayPrice)}</span>
              {showDiscount && (
                <>
                  <span className="text-lg text-stone-400 line-through mb-1.5">{DisplayPriceInRupees(basePrice)}</span>
                  <span className="text-xs font-bold text-[#4f6b4e] bg-[#E5E8CE] px-3 py-1.5 rounded-full mb-1.5">Save {DisplayPriceInRupees(saveAmount)} · {data?.discount}% off</span>
                </>
              )}
            </div>
            <p className="text-xs text-stone-500 mt-2">Inclusive of all taxes. Delivery charge, if applicable, is calculated at checkout.</p>

            <p className="text-xs text-[#4f6b4e] mt-3 flex items-center gap-1.5"><FaLock /> Secure Razorpay checkout · Online or Cash on Delivery</p>
          </section>

          <div className="flex items-center gap-3 flex-wrap">
            {displayStock > 0 ? (
              <span className="flex items-center gap-1.5 text-[#4f6b4e] text-sm font-semibold">
                <FaCheckCircle /> In stock
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-stone-600 text-sm font-semibold">
                <FaTimesCircle /> Currently unavailable
              </span>
            )}
            
            {displayStock > 0 && displayStock <= 5 && (
              <span className="text-xs text-[#8a5a44] font-semibold">Only {displayStock} {displayStock === 1 ? 'piece' : 'pieces'} left</span>
            )}
          </div>

          {/* ============================================================
              🛒  AMAZON-STYLE HORIZONTAL VARIANT SCROLL
              ============================================================ */}
          {variants.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-[#2f4230]">
                {selectedVariant ? (
                  <span>Colour: <span className="font-bold text-[#2f4230]">{selectedVariant.name}</span></span>
                ) : 'Select an option:'}
              </p>

              {/* Horizontal scrollable variant cards */}
              <div className="flex gap-3 overflow-x-auto scrollbar-none pb-1 -mx-1 px-1">
                {variants.map((v, index) => {
                  const isActive = selectedVariantIndex === index;
                  const variantMRP = v.price ?? data?.price ?? 0;
                  const variantPrice = pricewithDiscount(variantMRP, data?.discount);
                  return (
                    <button
                      key={index}
                      type="button"
                      onClick={() => { setGalleryMedia('image'); setGalleryOverride(false); setSelectedVariantIndex(index); }}
                      className={`group flex-shrink-0 w-[4.75rem] rounded-2xl border-2 overflow-hidden transition text-left focus:outline-none focus:ring-2 focus:ring-[#789575] ${
                        isActive
                          ? 'border-[#2f4230] bg-white shadow-md'
                          : 'border-[#789575]/25 bg-white hover:border-[#789575]'
                      }`}
                    >
                      <div className="w-full aspect-square bg-[#E5E8CE] overflow-hidden">
                        {v.image ? (
                          <img
                            src={v.image}
                            alt={v.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gray-100 flex items-center justify-center text-gray-400 text-[10px]">
                            No image
                          </div>
                        )}
                      </div>
                      <div className="p-2">
                        <p className={`text-[11px] font-medium truncate ${isActive ? 'text-[#2f4230]' : 'text-stone-700'}`}>
                          {v.name || `Variant ${index + 1}`}
                        </p>
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-[11px] font-bold text-gray-800">₹{variantPrice.toLocaleString('en-IN')}</span>
                          {data?.discount > 0 && variantMRP > variantPrice && (
                            <span className="text-[9px] text-gray-400 line-through">₹{variantMRP.toLocaleString('en-IN')}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedVariant && selectedVariant.stock !== undefined && selectedVariant.stock <= 5 && selectedVariant.stock > 0 && (
                <p className="text-xs text-[#8a5a44] font-semibold">
                  Only {selectedVariant.stock} left in this option
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2" aria-label="Product benefits">
            <span className="inline-flex min-h-10 items-center rounded-full border border-[#789575]/30 bg-white/60 px-3.5 text-xs font-semibold text-[#2f4230]">{blouseDetail ? `Blouse piece: ${blouseDetail}` : 'Blouse detail on WhatsApp'}</span>
            <span className="inline-flex min-h-10 items-center rounded-full border border-[#789575]/30 bg-white/60 px-3.5 text-xs font-semibold text-[#2f4230]">Cash on Delivery available</span>
            <span className="inline-flex min-h-10 items-center rounded-full border border-[#789575]/30 bg-white/60 px-3.5 text-xs font-semibold text-[#2f4230]">Quality checked</span>
          </div>

          {displayPrice > 0 && (
            <div className="rounded-2xl border border-[#789575]/30 bg-[#E5E8CE]/70 px-4 py-3 text-sm text-[#2f4230]">
              <p className="font-bold">Pay online or Cash on Delivery</p>
              <p>Online: {DisplayPriceInRupees(displayPrice)} + delivery · COD: {DisplayPriceInRupees(displayPrice + COD_FEE)} + delivery on delivery</p>
              <p className="text-xs mt-1">COD amount includes {DisplayPriceInRupees(COD_FEE)} COD fee. Delivery charge for your PIN, if applicable, is calculated at checkout.</p>
            </div>
          )}

          <div className="pt-1">
            <label htmlFor="product-pincode" className="text-sm font-semibold text-[#2f4230] flex items-center gap-2 mb-2"><FaMapMarkerAlt className="text-[#789575]" /> Check delivery</label>
            <div className="flex gap-2">
              <input 
                id="product-pincode" type="text" inputMode="numeric" autoComplete="postal-code" 
                value={pincode} 
                onChange={(e) => { setPincode(e.target.value); setPincodeResult(null); }} 
                onKeyDown={e => e.key === 'Enter' && handleCheckPincode()} 
                maxLength={6} 
                placeholder="Enter PIN code" 
                className="flex-1 min-h-12 border border-[#789575]/35 bg-white/70 rounded-full px-5 py-2.5 text-sm focus:outline-none focus:border-[#789575] focus:ring-2 focus:ring-[#E5E8CE] transition" 
              />
              <button 
                onClick={handleCheckPincode} 
                disabled={checkingPincode} 
                className="min-h-12 px-6 py-2.5 text-[#2f4230] rounded-full text-sm font-bold hover:bg-[#E5E8CE] transition disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#789575]"
              >
                {checkingPincode ? 'Checking...' : 'Check'}
              </button>
            </div>
            {!pincodeResult && (
              <p className="text-xs text-gray-400 mt-2">Enter your PIN code to check delivery availability and charges for your area.</p>
            )}
            {pincodeResult && (
              <div className={`mt-3 p-3 rounded-xl text-sm ${pincodeResult.available ? 'bg-[#E5E8CE]/70 border border-[#789575]/25' : 'bg-white/70 border border-[#789575]/25'}`}>
                {pincodeResult.available ? (
                  <div>
                    <p className="font-semibold text-[#2f4230] flex items-center gap-1.5"><FaCheckCircle /> Delivery available</p>
                    <p className="text-[#4f6b4e] text-xs">Estimated: {pincodeResult.estimatedTime}{pincodeResult.zoneName ? ` · ${pincodeResult.zoneName}` : ''}</p>
                    <p className="text-[#4f6b4e] text-xs">{pincodeResult.deliveryCharge === 0 ? 'Free delivery' : `Delivery: ₹${pincodeResult.deliveryCharge}`}</p>
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-[#2f4230] flex items-center gap-1.5"><FaTimesCircle /> Standard delivery available</p>
                    <p className="text-stone-600 text-xs">Estimated: {outsideDeliveryTime}</p>
                    <p className="text-stone-600 text-xs">Delivery charges, if applicable, will be shown at checkout.</p>
                  </div>
                )}
              </div>
            )}
          </div>

          <nav aria-label="Product details" className="flex gap-5 overflow-x-auto border-b border-[#789575]/25 text-sm font-semibold text-stone-500 no-scrollbar">
            <a href="#product-details" className="min-h-11 flex items-center border-b-2 border-[#2f4230] text-[#2f4230]">Details</a>
            <a href="#product-fabric" className="min-h-11 flex items-center hover:text-[#2f4230]">Fabric</a>
            <a href="#product-delivery" className="min-h-11 flex items-center hover:text-[#2f4230]">Delivery</a>
            <a href="#reviews-section" className="min-h-11 flex items-center hover:text-[#2f4230]">Reviews</a>
          </nav>

          {displayStock > 0 ? (
            <div className="hidden lg:grid grid-cols-2 gap-3">
              <AddToCartButton premium data={{ ...data, price: displayPrice, stock: displayStock, variant: selectedVariant, variantImage: selectedVariant?.image }} />
              <button onClick={handleBuyNow} disabled={buyNowLoading} className="w-full h-14 rounded-full bg-[#2f4230] hover:bg-[#1e2d20] disabled:opacity-70 text-[#f7f8ec] font-bold tracking-wide shadow-lg active:scale-[0.98] transition flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-[#789575] focus:ring-offset-2">
                <FaBolt /> {buyNowLoading ? 'Opening checkout…' : 'Buy Now'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <button disabled className="w-full py-3 bg-gray-200 text-gray-500 rounded-xl font-semibold cursor-not-allowed">
                Currently Unavailable
              </button>
              {whatsappProductUrl ? (
                <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 w-full min-h-12 border border-[#789575] text-[#2f4230] rounded-full font-semibold hover:bg-[#E5E8CE] transition">
                  <FaWhatsapp /> Ask About Availability
                </a>
              ) : (
                <p className="text-center text-sm text-stone-500 bg-stone-50 p-3 rounded-xl">Please check back soon or contact Akshara Collection for availability.</p>
              )}
            </div>
          )}

          {whatsappProductUrl && (
            <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="hidden lg:flex items-center justify-center gap-2 w-full min-h-12 rounded-full text-[#2f4230] font-semibold text-sm hover:bg-[#E5E8CE] active:scale-[0.98] transition focus:outline-none focus:ring-2 focus:ring-[#789575]">
              <FaWhatsapp className="text-lg" /> Ask on WhatsApp
            </a>
          )}

          {/* ============ COLLAPSIBLE DESCRIPTION SECTIONS ============ */}
          <section id="product-details" className="scroll-mt-28 border-t border-[#789575]/25 pt-6">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.24em] uppercase text-[#4f6b4e]">Product information</p>
              <h2 className="font-serif text-2xl font-semibold text-[#2f4230] mt-1">About this saree</h2>
              <p className="text-sm text-stone-600 leading-relaxed mt-3">{(data?.description && data.description.trim().length >= 25 ? data.description : 'A carefully selected saree from the Akshara Collection festive and occasion edit, chosen for graceful draping and timeless styling.')}</p>
            </div>
            <div id="product-fabric" className="mt-3 scroll-mt-28 border-t border-[#789575]/20">
              <ProductDescriptionTabs data={data} />
            </div>
          </section>

          <section id="product-delivery" className="scroll-mt-28 border-t border-[#789575]/25 divide-y divide-[#789575]/15">
            <CollapsibleSection title="Delivery & payment" defaultOpen>
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>We deliver across India. Your delivery charge and estimated delivery time are confirmed during checkout for your PIN code.</p>
                <p>Pay online in full through Razorpay Magic Checkout, or choose Cash on Delivery and pay the order total plus any delivery charge and ₹20 COD fee when your saree arrives.</p>
                <Link to="/page/shipping-policy" className="inline-block font-semibold text-[#2f4230] underline underline-offset-4">Read the shipping policy</Link>
              </div>
            </CollapsibleSection>
            <CollapsibleSection title="Returns & exchange">
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>Please review the return and exchange conditions before ordering, including eligibility, timelines and the condition in which the saree must be returned.</p>
                <Link to="/page/return-policy" className="inline-block font-semibold text-[#2f4230] underline underline-offset-4">Read the return policy</Link>
              </div>
            </CollapsibleSection>
            <CollapsibleSection title="Care & assistance">
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>Follow the care instructions provided with your saree. If you are unsure about fabric care, blouse-piece details, length or styling, message us before ordering and we will be happy to help.</p>
                {whatsappProductUrl && (
                  <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-[#2f4230] underline underline-offset-4">
                    <FaWhatsapp /> Ask Akshara Collection on WhatsApp
                  </a>
                )}
              </div>
            </CollapsibleSection>
          </section>
        </div>
      </div>

      {/* ============ REVIEWS SECTION ============ */}
      <div className="px-5 sm:px-8 lg:px-0">
      <div id="reviews-section" className="mt-14 sm:mt-20 pt-10 border-t border-[#789575]/25 scroll-mt-28">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <h2 className="font-serif text-3xl font-semibold text-stone-950 flex items-center gap-2">
            <FaCommentDots className="text-[#789575]" /> Customer reviews
            <span className="text-sm font-normal text-gray-500">({totalReviews})</span>
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500">Sort reviews:</span>
            <select 
              value={reviewSort} 
              onChange={(e) => setReviewSort(e.target.value)} 
              className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#789575] focus:ring-2 focus:ring-[#E5E8CE]"
            >
              <option value="recent">Most Recent</option>
              <option value="highest">Highest Rating</option>
              <option value="lowest">Lowest Rating</option>
            </select>
          </div>
        </div>

        {totalReviews > 0 && (
        <div className="bg-white/90 p-6 sm:p-8 rounded-[1.75rem] border border-[#789575]/20 shadow-sm mb-8">
          <div className="flex items-center gap-6 flex-wrap">
            <div className="text-center">
              <span className="text-4xl font-bold text-gray-800">{data?.avgRating ? Number(data?.avgRating).toFixed(1) : '0'}</span>
              <div className="flex text-amber-400 justify-center mt-1">
                {[1, 2, 3, 4, 5].map(s => (
                  s <= Math.round(data?.avgRating || 0) ? <FaStar key={s} className="text-sm" /> : <FaRegStar key={s} className="text-sm" />
                ))}
              </div>
              <span className="text-xs text-gray-500">{totalReviews} ratings</span>
            </div>
            <div className="flex-1 space-y-1.5 min-w-[150px]">
              {[5, 4, 3, 2, 1].map(star => (
                <div key={star} className="flex items-center gap-2">
                  <span className="text-xs text-gray-600 w-6">{star}</span>
                  <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400 rounded-full" style={{ width: `${totalReviews > 0 ? (ratingDist[star] / totalReviews) * 100 : 0}%` }} />
                  </div>
                  <span className="text-xs text-gray-400 w-8">{ratingDist[star]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        )}

        {reviewsLoading ? (
          <div className="text-center py-8 text-gray-400">Loading customer reviews…</div>
        ) : sortedReviews.length > 0 ? (
          <div>
            {/* Horizontal scrollable review cards */}
            <div className="flex gap-3 overflow-x-auto scrollbar-none pb-2 -mx-1 px-1">
              {sortedReviews.slice(0, 10).map((review, idx) => (
                <div key={idx} className="flex-shrink-0 w-72 sm:w-80 bg-white p-5 rounded-[1.5rem] border border-[#789575]/20 shadow-sm">
                  <div className="flex items-center gap-2.5 mb-2">
                    <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-semibold text-sm">
                      {(review.userId?.name || review.user?.name)?.[0] || 'C'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">{review.userId?.name || review.user?.name || 'Verified customer'}</p>
                      <p className="text-[10px] text-gray-400">{new Date(review.createdAt || review.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    </div>
                  </div>
                  <div className="flex text-amber-400 text-xs mb-1.5">
                    {[1, 2, 3, 4, 5].map(s => (
                      s <= Math.round(review.rating) ? <FaStar key={s} /> : <FaRegStar key={s} />
                    ))}
                  </div>
                  {review.comment && (
                    <p className="text-sm text-gray-600 leading-relaxed line-clamp-3">{review.comment}</p>
                  )}
                  {review.images?.length > 0 && (
                    <div className="flex gap-1.5 mt-2">
                      {review.images.slice(0, 3).map((img, i) => (
                        <img key={i} src={img} alt={`Review ${i}`} className="w-12 h-12 object-cover rounded-lg border border-gray-200" />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            {sortedReviews.length > 10 && (
              <p className="text-center text-xs text-gray-400 mt-3">
                Showing 10 of {sortedReviews.length} reviews
              </p>
            )}
          </div>
        ) : (
          <div className="text-center py-10 text-stone-500 bg-white/80 rounded-[1.75rem] border border-[#789575]/20">No customer reviews yet for this saree. Reviews from confirmed customers will appear here.</div>
        )}
      </div>

      <YouMayAlsoLike productId={data?._id} />
      <RecentlyViewed />
      <ProductQA productId={data?._id} />
      </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden bg-[#f7f8ec]/95 backdrop-blur-xl border-t border-[#789575]/25 shadow-[0_-12px_35px_rgba(47,66,48,0.12)] px-3 sm:px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto flex items-stretch gap-2 sm:gap-2.5">
          {whatsappProductUrl ? (
            <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" aria-label="Ask on WhatsApp" className="w-14 h-14 flex-shrink-0 rounded-full bg-[#E5E8CE] text-[#2f4230] flex items-center justify-center shadow-sm focus:outline-none focus:ring-2 focus:ring-[#789575]">
              <FaWhatsapp className="text-2xl" />
            </a>
          ) : null}
          {displayStock > 0 ? (
            <>
              <div className="flex-1 min-w-0">
                <AddToCartButton premium data={{ ...data, price: displayPrice, stock: displayStock, variant: selectedVariant, variantImage: selectedVariant?.image }} />
              </div>
              <button onClick={handleBuyNow} disabled={buyNowLoading} className="flex-1 min-w-0 min-h-14 px-2 rounded-full bg-[#2f4230] text-[#f7f8ec] text-sm sm:text-base font-bold leading-tight shadow-lg active:scale-[0.98] transition disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#789575]">
                {buyNowLoading ? 'Opening…' : 'Buy Now'}
              </button>
            </>
          ) : (
            <div className="flex-1 h-14 rounded-full bg-stone-200 text-stone-600 font-semibold flex items-center justify-center">Currently unavailable</div>
          )}
        </div>
      </div>

      {/* ============ LIGHTBOX ============ */}
      {lightboxOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4" onClick={() => { setLightboxOpen(false); setZoom(1); setPanX(0); setPanY(0); }}>
          <div className="relative max-w-5xl w-full h-full flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <img 
              src={mainImageSrc} 
              alt={selectedVariant?.name || data?.name || ''} 
              className="max-h-full max-w-full object-contain transition-transform duration-200"
              style={{ transform: `scale(${zoom}) translate(${panX}px, ${panY}px)` }}
              onTouchStart={(e) => {
                if (e.touches.length === 2) {
                  isPinching.current = true;
                  lastTouches.current = e.touches;
                } else if (e.touches.length === 1) {
                  isPinching.current = false;
                  if (zoom > 1) panStart.current = { x: e.touches[0].clientX - panX, y: e.touches[0].clientY - panY };
                  const now = Date.now();
                  if (now - lastTap.current < 300) {
                    setZoom(z => { if (z > 1) { setPanX(0); setPanY(0); return 1; } return 2.5; });
                  }
                  lastTap.current = now;
                }
              }}
              onTouchMove={(e) => {
                e.preventDefault();
                if (isPinching.current && e.touches.length === 2) {
                  const t1 = e.touches[0];
                  const t2 = e.touches[1];
                  const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
                  const lastDist = Math.hypot(lastTouches.current[0].clientX - lastTouches.current[1].clientX, lastTouches.current[0].clientY - lastTouches.current[1].clientY);
                  const newZoom = Math.min(4, Math.max(1, zoom * (dist / lastDist)));
                  setZoom(newZoom);
                  lastTouches.current = e.touches;
                } else if (!isPinching.current && zoom > 1 && e.touches.length === 1 && panStart.current) {
                  setPanX(e.touches[0].clientX - panStart.current.x);
                  setPanY(e.touches[0].clientY - panStart.current.y);
                }
              }}
              onTouchEnd={() => { isPinching.current = false; panStart.current = null; }}
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY > 0 ? -0.1 : 0.1;
                setZoom(z => Math.min(4, Math.max(1, z + delta)));
              }}
            />
            <button 
              onClick={() => { setLightboxOpen(false); setZoom(1); setPanX(0); setPanY(0); }} 
              aria-label="Close full image" className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors text-white focus:outline-none focus:ring-2 focus:ring-white"
            >
              <FaXmark className="text-xl" />
            </button>
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/60 text-sm bg-black/30 px-4 py-1.5 rounded-full">
              {selectedVariant?.name || data?.name || 'Saree'}
            </div>
            {zoom > 1 && (
              <button 
                onClick={() => { setZoom(1); setPanX(0); setPanY(0); }} 
                className="absolute bottom-4 right-4 text-white/60 text-xs border border-white/30 rounded-full px-3 py-1 hover:bg-white/10 transition"
              >
                Reset Zoom
              </button>
            )}
          </div>
        </div>
      )}

    </div>
  );
};

export default ProductDisplayPage;