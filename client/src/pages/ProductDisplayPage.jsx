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
import { FaHeart, FaRegHeart, FaWhatsapp, FaLink, FaShareAlt, FaTruck, FaShieldAlt, FaMedal, FaBolt, FaMapMarkerAlt, FaCheckCircle, FaTimesCircle, FaStar, FaRegStar, FaCheckDouble, FaTag, FaFire, FaLeaf, FaFeatherAlt, FaMagic, FaGem, FaCommentDots, FaChevronDown, FaChevronUp, FaCreditCard, FaMoneyBillWave, FaLock } from 'react-icons/fa';
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees';
import { pricewithDiscount } from '../utils/PriceWithDiscount';
import AddToCartButton from '../components/AddToCartButton';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';
import { useGlobalContext } from '../provider/GlobalProvider';

const CollapsibleSection = ({ title, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-gray-100 last:border-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-gray-50/50 transition-colors"
      >
        <span className="text-sm font-semibold text-gray-800">{title}</span>
        {open ? <FaChevronUp size={12} className="text-gray-400" /> : <FaChevronDown size={12} className="text-gray-400" />}
      </button>
      {open && (
        <div className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  );
};

const ProductDescriptionTabs = ({ data }) => {
  const details = data?.more_details || {};
  const hasDetails = Object.keys(details).length > 0;

  return (
    <div>
      {/* Amazon-style key-value rows */}
      {hasDetails ? (
        <div>
          <div className="flex items-center gap-4 px-4 pt-3 pb-2 border-b border-gray-200">
            <span className="text-sm font-bold text-rose-600 border-b-2 border-rose-600 pb-2">Details</span>
            <span className="text-sm font-medium text-gray-500 pb-2">Explore</span>
            <span className="text-sm font-medium text-gray-500 pb-2">Reviews</span>
          </div>
          <div className="px-4 py-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-0">
              {Object.entries(details).map(([key, val], i) => (
                <div key={i} className="flex items-start gap-2 py-2.5 border-b border-gray-100 last:border-0">
                  <span className="text-sm font-medium text-gray-500 min-w-[110px] flex-shrink-0">{key}</span>
                  <span className="text-sm text-gray-800">{val}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="px-5 py-5 bg-gradient-to-br from-amber-50 to-rose-50/60">
          <p className="text-sm font-semibold text-stone-800">Saree details</p>
          <p className="text-sm text-stone-600 leading-relaxed mt-1">
            For fabric, length, blouse-piece and close-up details, message us on WhatsApp before ordering. Every piece is quality-checked before dispatch.
          </p>
        </div>
      )}
    </div>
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

const TRUST_BADGES = [
  { icon: FaTruck, label: 'Pan-India Delivery', sub: 'Carefully packed', bg: 'bg-amber-50', ic: 'text-amber-700' },
  { icon: FaShieldAlt, label: 'Cash on Delivery', sub: 'Pay at your door', bg: 'bg-rose-50', ic: 'text-rose-700' },
  { icon: FaMedal, label: 'Quality Checked', sub: 'Before dispatch', bg: 'bg-amber-50', ic: 'text-amber-700' },
  { icon: FaWhatsapp, label: 'Personal Assistance', sub: 'Help on WhatsApp', bg: 'bg-emerald-50', ic: 'text-emerald-700' },
];

const LOVE_FEATURES = [
  { icon: FaGem, label: 'Curated premium edit' },
  { icon: FaMagic, label: 'Graceful festive drape' },
  { icon: FaFeatherAlt, label: 'Elegant occasion styling' },
  { icon: FaLeaf, label: 'Timeless Indian craft' },
];

const ProductDisplayPage = () => {
  const params = useParams();
  const productId = params?.product?.split('-')?.slice(-1)[0];
  const [data, setData] = useState({ name: '', image: [] });
  const [image, setImage] = useState(0);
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
  const [paymentChoice, setPaymentChoice] = useState(() => {
    try { return localStorage.getItem('preferredPaymentMethod') || 'partial_cod'; } catch { return 'partial_cod'; }
  });
  const [buyNowLoading, setBuyNowLoading] = useState(false);
  const touchStartX = useRef(null);
  const navigate = useNavigate();
  const { fetchCartItem } = useGlobalContext();
  const cartItems = useSelector(state => state.cartItem.cart);
  
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(null);
  const variants = data?.variants || [];
  const selectedVariant = selectedVariantIndex !== null ? variants[selectedVariantIndex] : null;

  const [ratingDist, setRatingDist] = useState({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewSort, setReviewSort] = useState('recent');
  const [viewingCount, setViewingCount] = useState(0);
  const [pincode, setPincode] = useState('');
  const [pincodeResult, setPincodeResult] = useState(null);
  const [checkingPincode, setCheckingPincode] = useState(false);
  const siteSettings = useSelector(state => state.site.settings);
  const outsideDeliveryTime = siteSettings?.outside_delivery_time || '3-4 days';

  const mainImageSrc = selectedVariant?.image 
      ? selectedVariant.image 
      : (data?.image?.[image] || null);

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
    if (!productId) return;
    const seed = productId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    setViewingCount(8 + (seed % 16));
    const iv = setInterval(() => {
      setViewingCount(prev => {
        const delta = Math.random() > 0.5 ? 1 : -1;
        return Math.max(4, Math.min(32, prev + delta));
      });
    }, 12000);
    return () => clearInterval(iv);
  }, [productId]);

  useEffect(() => {
    setSelectedVariantIndex(null);
    setImage(0);
    setRatingDist({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    setReviews([]);
    setData({ name: '', image: [] });
    setNotFound(false);
    fetchProductDetails();
    if (/^[a-f\d]{24}$/i.test(productId || '')) fetchReviewDist();
    if (user?._id) checkWishlist();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [params]);

  // Auto-select first variant when product data loads
  useEffect(() => {
    if (data?.variants && data.variants.length > 0) {
      setSelectedVariantIndex(0);
    } else {
      setSelectedVariantIndex(null);
    }
  }, [data?.variants]);

  useEffect(() => {
    if (!data?.image || data.image.length <= 1) return;
    const iv = setInterval(() => setImage(prev => (prev + 1) % data.image.length), 4500);
    return () => clearInterval(iv);
  }, [data?.image]);

  useEffect(() => {
    if (data?._id) setNotifyRequested(!!localStorage.getItem(`notify_stock_${data._id}`));
  }, [data?._id]);

  const handleCheckPincode = async () => {
    const cleaned = pincode.trim();
    if (!cleaned || cleaned.length < 6) {
      toast.error('Enter a valid 6-digit pincode');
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
      navigator.clipboard.writeText(url);
      toast.success('Link copied!');
    }
    setShowShareMenu(false);
  };

  const toggleWishlist = async () => {
    if (!user?._id) {
      toast.error('Please login to add to wishlist');
      return;
    }
    try {
      const res = await Axios({
        ...(wishlisted ? SummaryApi.removeFromWishlist : SummaryApi.addToWishlist),
        data: { productId }
      });
      if (res.data.success) {
        setWishlisted(!wishlisted);
        toast.success(wishlisted ? 'Removed from wishlist' : 'Added to wishlist');
      }
    } catch (error) {
      AxiosToastError(error);
    }
  };

  const displayPrice = selectedVariant ? selectedVariant.price : pricewithDiscount(data?.price, data?.discount);
  const displayStock = selectedVariant ? (selectedVariant.stock ?? 0) : (data?.stock ?? 0);
  const isBestseller = (data?.reviewCount || 0) >= 1 || (data?.avgRating || 0) >= 4;
  const showDiscount = !selectedVariant && data?.discount > 0 && data?.discount <= 70;
  const displayUnit = data?.unit && !/^\d+$/.test(String(data.unit).trim()) ? data.unit : 'Premium festive & occasion edit';
  const totalReviews = reviews.length;
  const partialCodAdvance = Math.max(1, Math.ceil(Number(displayPrice || 0) * 0.3));
  const partialCodBalance = Math.max(0, Number(displayPrice || 0) - partialCodAdvance);
  const whatsappNumber = String(siteSettings?.whatsapp_number || '').replace(/\D/g, '');
  const whatsappProductUrl = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello Akshara Collection, I want details about ${data?.name || 'this saree'} (${DisplayPriceInRupees(displayPrice)}). ${window.location.href}`)}`
    : '';
  const paymentOptions = [
    { id: 'online', title: 'Pay full online', sub: 'UPI, cards & net banking', payNow: Number(displayPrice || 0), onDelivery: 0, icon: FaCreditCard },
    { id: 'partial_cod', title: 'Partial COD', sub: '30% advance + 70% on delivery', payNow: partialCodAdvance, onDelivery: partialCodBalance, icon: FaShieldAlt, badge: 'Recommended' },
    { id: 'cod', title: 'Full Cash on Delivery', sub: 'Pay when your saree arrives', payNow: 0, onDelivery: Number(displayPrice || 0), icon: FaMoneyBillWave },
  ];
  const selectedPayment = paymentOptions.find(option => option.id === paymentChoice) || paymentOptions[1];
  const choosePayment = (choice) => {
    setPaymentChoice(choice);
    try { localStorage.setItem('preferredPaymentMethod', choice); } catch {}
  };
  const handleBuyNow = async () => {
    if (!user?._id) {
      toast.error('Please login to buy this saree');
      navigate('/login');
      return;
    }
    try {
      setBuyNowLoading(true);
      choosePayment(paymentChoice);
      const variantName = selectedVariant?.name || '';
      const alreadyInCart = cartItems.some(item => item.productId?._id === data?._id && (item.variant?.name || '') === variantName);
      if (!alreadyInCart) {
        const payload = { productId: data?._id };
        if (variantName) payload.variant = { name: variantName, price: selectedVariant?.price ?? null, image: selectedVariant?.image || '' };
        const response = await Axios({ ...SummaryApi.addTocart, data: payload });
        if (!response.data.success) throw new Error(response.data.message || 'Unable to add this saree');
        if (fetchCartItem) await fetchCartItem();
      }
      navigate('/checkout');
    } catch (error) {
      AxiosToastError(error);
    } finally {
      setBuyNowLoading(false);
    }
  };
  const moveGallery = (direction) => {
    if (!data?.image?.length || selectedVariant?.image) return;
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
      <div className="ak-page min-h-screen px-4 py-8">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-8 animate-pulse">
          <div className="aspect-[3/4] rounded-[2.25rem] bg-rose-100 border border-amber-100" />
          <div className="space-y-4 pt-4">
            <div className="h-4 w-36 rounded-full bg-rose-100" />
            <div className="h-14 w-4/5 rounded-2xl bg-rose-100" />
            <div className="h-5 w-2/5 rounded-full bg-amber-100" />
            <div className="h-52 rounded-[1.75rem] bg-white border border-amber-100" />
            <div className="h-14 rounded-full bg-stone-200" />
            <p className="text-sm text-stone-500">Loading your saree…</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans bg-[#f7f8ec] bg-[radial-gradient(circle_at_top_left,rgba(229,232,206,0.35),transparent_34rem),linear-gradient(to_bottom,#f7f8ec,#f7f8ec_42%,#E5E8CE)] pb-28 lg:pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7">
        <div className="flex items-center justify-between gap-4">
          <BackButton />
          <p className="hidden sm:block text-[11px] font-semibold tracking-[0.22em] uppercase text-stone-500">Akshara Collection · Premium Saree Edit</p>
        </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(380px,0.92fr)] gap-8 xl:gap-14 mt-5 items-start">
        
        {/* ============ LEFT: IMAGES ============ */}
        <div className="space-y-4 lg:sticky lg:top-24">
          <div
            className="relative rounded-[2.25rem] overflow-hidden bg-white shadow-[0_28px_80px_rgba(47,66,48,0.16)] border border-amber-100 ring-1 ring-white group touch-pan-y"
            onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touchStartX.current === null) return;
              const distance = e.changedTouches[0].clientX - touchStartX.current;
              if (Math.abs(distance) > 45) moveGallery(distance < 0 ? 1 : -1);
              touchStartX.current = null;
            }}
          >
            {mainImageSrc ? (
              <img 
                src={mainImageSrc} 
                alt={selectedVariant?.name || data?.name || ''} 
                className="w-full h-auto aspect-[4/5] sm:aspect-[3/4] object-cover cursor-zoom-in transition-transform duration-700 group-hover:scale-[1.03]"
                onClick={() => setLightboxOpen(true)}
              />
            ) : (
              <div className="w-full aspect-[4/5] sm:aspect-[3/4] bg-rose-50/50 flex items-center justify-center text-rose-300">
                <span className="text-sm">No Image</span>
              </div>
            )}
            
            <div className="absolute top-4 left-4 bg-white/90 backdrop-blur-md text-stone-800 text-[11px] font-semibold tracking-[0.14em] uppercase px-3.5 py-2 rounded-full shadow-lg border border-amber-100 z-10">
              Akshara Collection
            </div>

            {selectedVariant && (
              <div className="absolute top-4 left-4 bg-rose-600 text-white text-xs font-bold px-3 py-1.5 rounded-full shadow-lg z-10">
                {selectedVariant.name || 'Variant'}
              </div>
            )}

            <button 
              onClick={toggleWishlist}
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/90 backdrop-blur-sm shadow-md flex items-center justify-center hover:scale-110 active:scale-95 transition-all duration-300 border border-rose-100 z-10 hover:shadow-rose-200/50"
            >
              {wishlisted ? <FaHeart className="text-rose-500 text-lg" /> : <FaRegHeart className="text-gray-600 text-lg" />}
            </button>

            <div className="absolute bottom-4 right-4 z-10">
              <button 
                onClick={() => setShowShareMenu(!showShareMenu)}
                className="w-10 h-10 rounded-full bg-white/90 backdrop-blur-sm shadow-md flex items-center justify-center hover:scale-110 active:scale-95 transition-all duration-300 border border-rose-100 hover:shadow-rose-200/50"
              >
                <FaShareAlt className="text-gray-600 text-sm" />
              </button>
              {showShareMenu && (
                <div className="absolute bottom-12 right-0 bg-white rounded-xl shadow-2xl border border-rose-100 p-1.5 min-w-[140px] z-20">
                  <button onClick={() => handleShare('whatsapp')} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-rose-50 rounded-lg text-sm text-gray-700 transition-colors">
                    <FaWhatsapp className="text-green-500" /> WhatsApp
                  </button>
                  <button onClick={() => handleShare('copy')} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-rose-50 rounded-lg text-sm text-gray-700 transition-colors">
                    <FaLink className="text-blue-500" /> Copy Link
                  </button>
                </div>
              )}
            </div>

            <button 
              onClick={() => setLightboxOpen(true)} 
              className="absolute bottom-4 left-4 bg-stone-900/80 backdrop-blur-md text-white text-xs font-semibold pl-3 pr-3.5 py-2 rounded-full shadow-lg flex items-center gap-1.5 hover:bg-stone-900 active:scale-95 transition-all duration-300 border border-white/20"
            >
              <FaExpand className="text-xs" /> View drape
            </button>

            {!selectedVariant?.image && data?.image?.length > 1 && (
              <>
                <button onClick={() => moveGallery(-1)} aria-label="Previous image" className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-amber-100 flex items-center justify-center text-stone-800 hover:scale-105 active:scale-95 transition"><FaAngleLeft /></button>
                <button onClick={() => moveGallery(1)} aria-label="Next image" className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-amber-100 flex items-center justify-center text-stone-800 hover:scale-105 active:scale-95 transition"><FaAngleRight /></button>
                <span className="absolute top-4 left-1/2 -translate-x-1/2 z-10 bg-stone-950/55 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full backdrop-blur">{image + 1} / {data.image.length}</span>
              </>
            )}
            {!selectedVariant?.image && data?.image?.length > 1 && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 z-10">
                {data?.image?.map((_, i) => (
                  <div key={i} className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${i === image ? 'bg-white w-4' : 'bg-white/50'}`} />
                ))}
              </div>
            )}
          </div>

          {!selectedVariant?.image && data?.image?.length > 1 && (
            <div className="relative">
              <div ref={imageContainer} className="flex gap-3 overflow-x-auto pb-2 scroll-smooth no-scrollbar">
                {data?.image?.map((img, index) => (
                  <button
                    key={index}
                    onClick={() => {
                      if (selectedVariantIndex !== null) setSelectedVariantIndex(null);
                      setImage(index);
                    }}
                    className={`w-20 h-24 min-w-[80px] rounded-2xl overflow-hidden border-2 transition-all duration-300 flex-shrink-0 bg-white ${index === image ? 'border-rose-700 ring-2 ring-rose-100 shadow-lg' : 'border-amber-100 opacity-75 hover:opacity-100 hover:border-rose-300'}`}
                  >
                    <img src={img} alt={`Thumbnail ${index}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
              <button 
                onClick={() => imageContainer.current.scrollLeft -= 120} 
                className="absolute left-0 top-1/2 -translate-y-1/2 -ml-2 w-8 h-8 bg-white rounded-full shadow-lg flex items-center justify-center border border-rose-100 hover:bg-rose-50 transition-colors"
              >
                <FaAngleLeft className="text-gray-600 text-sm" />
              </button>
              <button 
                onClick={() => imageContainer.current.scrollLeft += 120} 
                className="absolute right-0 top-1/2 -translate-y-1/2 -mr-2 w-8 h-8 bg-white rounded-full shadow-lg flex items-center justify-center border border-rose-100 hover:bg-rose-50 transition-colors"
              >
                <FaAngleRight className="text-gray-600 text-sm" />
              </button>
            </div>
          )}

          {selectedVariant?.image && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-500">Variant Image:</span>
              <div className="w-20 h-20 rounded-xl overflow-hidden border-2 border-rose-500 ring-2 ring-rose-200 shadow-md">
                <img src={selectedVariant.image} alt={selectedVariant.name} className="w-full h-full object-cover" />
              </div>
              <button 
                onClick={() => setSelectedVariantIndex(null)} 
                className="text-xs text-rose-500 hover:text-rose-700 font-medium underline"
              >
                Clear variant
              </button>
            </div>
          )}

        </div>

        {/* ============ RIGHT: INFO ============ */}
        <div className="space-y-5 lg:pt-1">
          {isBestseller && (
            <div className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-800 text-[11px] font-semibold tracking-[0.16em] uppercase px-3.5 py-1.5 rounded-full border border-amber-200/70">
              <FaGem className="text-amber-600" /> Curated Edit
            </div>
          )}

          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-stone-950 leading-[1.05] tracking-tight">{data?.name}</h1>
          
          <p className="text-base text-stone-500 -mt-2 tracking-wide">{displayUnit}</p>
          <div className="h-px bg-gradient-to-r from-amber-300 via-rose-200 to-transparent" />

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
                <span className="text-sm text-gray-500 group-hover:text-rose-500 transition-colors">
                  ({data?.reviewCount || totalReviews} rating{(data?.reviewCount || totalReviews) !== 1 ? 's' : ''})
                </span>
              </button>
            )}
          </div>

          {/* ============================================================
              🛒  AMAZON-STYLE HORIZONTAL VARIANT SCROLL
              ============================================================ */}
          {variants.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-gray-700">
                {selectedVariant ? (
                  <span>Colour: <span className="font-bold text-gray-900">{selectedVariant.name}</span></span>
                ) : 'Select Colour:'}
              </p>

              {/* Horizontal scrollable variant cards */}
              <div className="flex gap-3 overflow-x-auto scrollbar-none pb-1 -mx-1 px-1">
                {variants.map((v, index) => {
                  const isActive = selectedVariantIndex === index;
                  const variantPrice = v.price ?? data?.price ?? 0;
                  const variantMRP = data?.price ?? variantPrice;
                  return (
                    <button
                      key={index}
                      type="button"
                      onClick={() => setSelectedVariantIndex(isActive ? null : index)}
                      className={`group flex-shrink-0 w-24 sm:w-28 rounded-xl border-2 overflow-hidden transition-all duration-200 text-left ${
                        isActive
                          ? 'border-rose-500 bg-white shadow-md'
                          : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <div className="w-full aspect-[3/4] bg-gray-50 overflow-hidden">
                        {v.image ? (
                          <img
                            src={v.image}
                            alt={v.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gray-100 flex items-center justify-center text-gray-400 text-[10px]">
                            No img
                          </div>
                        )}
                      </div>
                      <div className="p-2">
                        <p className={`text-[11px] font-medium truncate ${isActive ? 'text-rose-600' : 'text-gray-800'}`}>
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
                <p className="text-xs text-rose-500 font-medium flex items-center gap-1">
                  Limited piece · Only {selectedVariant.stock} left in this colour
                </p>
              )}
            </div>
          )}

          <section className="rounded-[1.75rem] bg-white/90 backdrop-blur border border-amber-100 p-5 sm:p-6 shadow-[0_18px_50px_rgba(79,107,78,0.08)]">
            <p className="text-[11px] font-semibold tracking-[0.2em] uppercase text-rose-700">Special price</p>
            <div className="flex items-end gap-3 flex-wrap mt-2">
              <span className="font-serif text-4xl sm:text-5xl font-semibold text-stone-950">{DisplayPriceInRupees(displayPrice)}</span>
              {showDiscount && (
                <>
                  <span className="text-lg text-stone-400 line-through mb-1.5">{DisplayPriceInRupees(data?.price)}</span>
                  <span className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-100 px-3 py-1.5 rounded-full mb-1.5">Save {data?.discount}%</span>
                </>
              )}
            </div>
            <p className="text-xs text-stone-500 mt-2">Inclusive of all taxes · Pan-India delivery</p>

            <div className="mt-5">
              <div className="flex items-center justify-between gap-3 mb-3">
                <p className="text-sm font-bold text-stone-900">Choose how to pay</p>
                <span className="inline-flex items-center gap-1 text-[11px] text-stone-500"><FaLock className="text-emerald-600" /> Secure checkout</span>
              </div>
              <div className="space-y-2.5" role="radiogroup" aria-label="Payment options">
                {paymentOptions.map(({ id, title, sub, payNow, onDelivery, icon: Icon, badge }) => {
                  const active = paymentChoice === id;
                  return (
                    <button key={id} type="button" role="radio" aria-checked={active} onClick={() => choosePayment(id)} className={`w-full text-left rounded-2xl border p-3.5 sm:p-4 transition-all active:scale-[0.99] ${active ? 'border-rose-700 bg-rose-50/80 shadow-md shadow-rose-100 ring-1 ring-rose-200' : 'border-amber-100 bg-[#f7f8ec] hover:border-rose-200 hover:bg-white'}`}>
                      <span className="flex items-start gap-3">
                        <span className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${active ? 'bg-rose-700 text-white' : 'bg-white text-rose-700 border border-amber-100'}`}><Icon /></span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-stone-950 text-sm">{title}</span>
                            {badge && <span className="text-[10px] font-bold tracking-wide uppercase bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">{badge}</span>}
                          </span>
                          <span className="block text-xs text-stone-500 mt-0.5">{sub}</span>
                          <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs mt-2">
                            <span>Pay now <strong className="text-stone-950">{DisplayPriceInRupees(payNow)}</strong></span>
                            <span>On delivery <strong className="text-stone-950">{DisplayPriceInRupees(onDelivery)}</strong></span>
                          </span>
                        </span>
                        <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 ${active ? 'border-rose-700 bg-rose-700' : 'border-stone-300 bg-white'}`}>{active && <span className="w-2 h-2 rounded-full bg-white" />}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-stone-500 mt-3">Your choice is saved and selected again at checkout.</p>
            </div>
          </section>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-2">
            {displayStock > 0 ? (
              <span className="flex items-center gap-1.5 text-emerald-600 text-sm font-medium bg-emerald-50 px-3 py-1.5 rounded-full">
                <FaCheckCircle /> In Stock
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-rose-600 text-sm font-medium bg-rose-50 px-3 py-1.5 rounded-full">
                <FaTimesCircle /> Out of Stock
              </span>
            )}
            
            {displayStock > 0 && displayStock <= 5 && (
              <span className="text-xs text-amber-800 font-medium bg-amber-50 border border-amber-100 px-3 py-1 rounded-full">Limited piece · Only {displayStock} left</span>
            )}
          </div>

          {displayStock > 0 ? (
            <div className="space-y-3">
              <button onClick={handleBuyNow} disabled={buyNowLoading} className="w-full h-14 rounded-full bg-rose-700 hover:bg-rose-800 disabled:opacity-70 text-white font-bold tracking-wide shadow-xl shadow-rose-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                <FaBolt /> {buyNowLoading ? 'Preparing checkout...' : `Buy Now · ${selectedPayment.title}`}
              </button>
              <AddToCartButton premium data={{ ...data, price: displayPrice, stock: displayStock, variant: selectedVariant, variantImage: selectedVariant?.image }} />
            </div>
          ) : (
            <div className="space-y-3">
              <button disabled className="w-full py-3 bg-gray-200 text-gray-500 rounded-xl font-semibold cursor-not-allowed">
                Out of Stock
              </button>
              {notifyRequested ? (
                <div className="text-center text-sm text-emerald-600 bg-emerald-50 p-2 rounded-xl flex items-center justify-center gap-2">
                  <FaCheckDouble /> You're on the notify list! We'll let you know.
                </div>
              ) : (
                <button 
                  onClick={() => {
                    localStorage.setItem(`notify_stock_${data?._id}`, 'true');
                    setNotifyRequested(true);
                    toast.success('You will be notified when back in stock!');
                  }}
                  className="w-full py-3 border-2 border-rose-500 text-rose-500 rounded-xl font-semibold hover:bg-rose-50 transition-colors"
                >
                  Notify Me When Back in Stock
                </button>
              )}
            </div>
          )}

          {whatsappProductUrl && (
            <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 w-full h-12 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold text-sm shadow-sm hover:bg-emerald-100 active:scale-[0.98] transition-all">
              <FaWhatsapp className="text-lg" /> Ask on WhatsApp
            </a>
          )}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2.5 text-stone-700 bg-white p-3.5 rounded-2xl border border-amber-100 shadow-sm">
              <FaTruck className="text-amber-700" /> Pan-India delivery
            </div>
            <div className="flex items-center gap-2.5 text-stone-700 bg-white p-3.5 rounded-2xl border border-rose-100 shadow-sm">
              <FaShieldAlt className="text-rose-700" /> Cash on Delivery
            </div>
          </div>

          <div className="bg-gradient-to-r from-[#f7f8ec] to-rose-50/70 p-5 rounded-3xl border border-amber-100 shadow-sm">
            <h4 className="font-serif text-base font-semibold text-stone-900 flex items-center gap-2 mb-2">
              <FaGem className="text-amber-700" /> The Akshara assurance
            </h4>
            <ul className="text-sm text-stone-600 space-y-1.5 leading-relaxed">
              <li>• Quality-checked before dispatch</li>
              <li>• Personal help for fabric, blouse and drape details</li>
              <li>• Cash on delivery across India</li>
            </ul>
          </div>

          <div className="bg-white p-5 rounded-3xl border border-amber-100 shadow-sm">
            <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2 mb-2">
              <FaMapMarkerAlt className="text-rose-400" /> Check Delivery for Your Area
            </h4>
            <div className="flex gap-2">
              <input 
                type="text" 
                value={pincode} 
                onChange={(e) => { setPincode(e.target.value); setPincodeResult(null); }} 
                onKeyDown={e => e.key === 'Enter' && handleCheckPincode()} 
                maxLength={6} 
                placeholder="Enter 6-digit pincode" 
                className="flex-1 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 transition" 
              />
              <button 
                onClick={handleCheckPincode} 
                disabled={checkingPincode} 
                className="px-6 py-2.5 bg-rose-500 text-white rounded-xl text-sm font-semibold hover:bg-rose-600 transition-colors disabled:opacity-70"
              >
                {checkingPincode ? 'Checking...' : 'Check'}
              </button>
            </div>
            {!pincodeResult && (
              <p className="text-xs text-gray-400 mt-2">Enter pincode to check delivery availability</p>
            )}
            {pincodeResult && (
              <div className={`mt-3 p-3 rounded-xl text-sm ${pincodeResult.available ? 'bg-emerald-50 border border-emerald-200' : 'bg-rose-50 border border-rose-200'}`}>
                {pincodeResult.available ? (
                  <div>
                    <p className="font-semibold text-emerald-700 flex items-center gap-1.5"><FaCheckCircle /> Delivery Available!</p>
                    <p className="text-emerald-600 text-xs">Estimated: {pincodeResult.estimatedTime}{pincodeResult.zoneName ? ` · ${pincodeResult.zoneName}` : ''}</p>
                    <p className="text-emerald-600 text-xs">{pincodeResult.deliveryCharge === 0 ? '✨ Free Delivery' : `Delivery: ₹${pincodeResult.deliveryCharge}`}</p>
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-rose-700 flex items-center gap-1.5"><FaTimesCircle /> Standard Delivery</p>
                    <p className="text-rose-600 text-xs">Estimated: {outsideDeliveryTime}</p>
                    <p className="text-rose-600 text-xs">Charges may apply</p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <h4 className="font-serif text-lg font-semibold text-stone-900 mb-3">Why you’ll love this</h4>
            <div className="grid grid-cols-2 gap-2">
              {LOVE_FEATURES.map(({ icon: Icon, label }) => (
                <div key={label} className="flex items-center gap-2.5 bg-white p-3.5 rounded-2xl border border-amber-100 shadow-sm">
                  <Icon className="text-rose-400 text-sm" />
                  <span className="text-xs text-gray-700">{label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {TRUST_BADGES.map(({ icon: Icon, label, sub, bg, ic }) => (
              <div key={label} className={`flex items-center gap-2.5 p-3.5 rounded-2xl ${bg} border border-white shadow-sm`}>
                <Icon className={`${ic} text-sm`} />
                <div>
                  <p className="text-xs font-medium text-gray-700">{label}</p>
                  <p className="text-[10px] text-gray-500">{sub}</p>
                </div>
              </div>
            ))}
          </div>

          {/* ============ COLLAPSIBLE DESCRIPTION SECTIONS ============ */}
          <section className="bg-white rounded-[1.75rem] border border-amber-100 shadow-sm overflow-hidden">
            <div className="px-5 pt-5">
              <p className="text-[11px] font-semibold tracking-[0.2em] uppercase text-rose-700">The details</p>
              <h2 className="font-serif text-2xl font-semibold text-stone-950 mt-1">Crafted to be worn beautifully</h2>
              {data?.description && <p className="text-sm text-stone-600 leading-relaxed mt-3">{data.description}</p>}
            </div>
            <div className="mt-3 border-t border-amber-50">
              <ProductDescriptionTabs data={data} />
            </div>
          </section>

          <section className="bg-white rounded-[1.75rem] border border-amber-100 shadow-sm overflow-hidden divide-y divide-amber-50">
            <CollapsibleSection title="Delivery & payment" defaultOpen>
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>Pan-India delivery with quality check before dispatch.</p>
                <p>Choose full online payment, Partial COD (30% advance + 70% on delivery), or full Cash on Delivery at checkout.</p>
                <Link to="/page/shipping-policy" className="inline-block font-semibold text-rose-700 hover:underline">Read shipping policy</Link>
              </div>
            </CollapsibleSection>
            <CollapsibleSection title="Care, returns & help">
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>For fabric, blouse-piece, length or close-up photos, message us before ordering and we will help personally.</p>
                <Link to="/page/return-policy" className="inline-block font-semibold text-rose-700 hover:underline">Read return policy</Link>
              </div>
            </CollapsibleSection>
          </section>
        </div>
      </div>

      {/* ============ REVIEWS SECTION ============ */}
      <div id="reviews-section" className="mt-16 sm:mt-20 pt-10 border-t border-amber-100">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <h2 className="font-serif text-3xl font-semibold text-stone-950 flex items-center gap-2">
            <FaCommentDots className="text-rose-400" /> Customer Reviews
            <span className="text-sm font-normal text-gray-500">({totalReviews})</span>
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500">Sort by:</span>
            <select 
              value={reviewSort} 
              onChange={(e) => setReviewSort(e.target.value)} 
              className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
            >
              <option value="recent">Most Recent</option>
              <option value="highest">Highest Rating</option>
              <option value="lowest">Lowest Rating</option>
            </select>
          </div>
        </div>

        <div className="bg-white/90 p-6 sm:p-8 rounded-[1.75rem] border border-amber-100 shadow-sm mb-8">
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

        {reviewsLoading ? (
          <div className="text-center py-8 text-gray-400">Loading reviews...</div>
        ) : sortedReviews.length > 0 ? (
          <div>
            {/* Horizontal scrollable review cards */}
            <div className="flex gap-3 overflow-x-auto scrollbar-none pb-2 -mx-1 px-1">
              {sortedReviews.slice(0, 10).map((review, idx) => (
                <div key={idx} className="flex-shrink-0 w-72 sm:w-80 bg-white p-5 rounded-[1.5rem] border border-amber-100 shadow-sm">
                  <div className="flex items-center gap-2.5 mb-2">
                    <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-semibold text-sm">
                      {review.user?.name?.[0] || 'U'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">{review.user?.name || 'Anonymous'}</p>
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
          <div className="text-center py-10 text-stone-500 bg-white/80 rounded-[1.75rem] border border-amber-100">No reviews yet. Be the first to share your drape.</div>
        )}
      </div>

      <YouMayAlsoLike productId={data?._id} />
      <RecentlyViewed />
      <ProductQA productId={data?._id} />
      </div>

      {displayStock > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden bg-white/92 backdrop-blur-xl border-t border-amber-100 shadow-[0_-12px_35px_rgba(79,107,78,0.12)] px-4 py-3">
          <div className="max-w-xl mx-auto flex items-center gap-3">
            <div className="min-w-[92px]">
              <p className="text-[10px] font-semibold tracking-[0.14em] uppercase text-stone-500">Price</p>
              <p className="font-serif text-xl font-semibold text-stone-950 leading-tight">{DisplayPriceInRupees(displayPrice)}</p>
              <p className="text-[10px] text-rose-700 font-medium">Partial COD available</p>
            </div>
            <div className="flex-1">
              <AddToCartButton premium data={{ ...data, price: displayPrice, stock: displayStock, variant: selectedVariant, variantImage: selectedVariant?.image }} />
            </div>
          </div>
        </div>
      )}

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
              className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors text-white"
            >
              <FaXmark className="text-xl" />
            </button>
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/60 text-sm bg-black/30 px-4 py-1.5 rounded-full">
              {selectedVariant?.name || 'Product'} Image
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