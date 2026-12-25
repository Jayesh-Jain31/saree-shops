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
import { FaHeart, FaRegHeart, FaWhatsapp, FaLink, FaShareAlt, FaTruck, FaShieldAlt, FaMedal, FaBolt, FaMapMarkerAlt, FaCheckCircle, FaTimesCircle, FaStar, FaRegStar, FaCheckDouble, FaTag, FaFire, FaLeaf, FaFeatherAlt, FaMagic, FaGem, FaCommentDots, FaChevronDown, FaChevronUp, FaCreditCard, FaMoneyBillWave, FaLock, FaPlay } from 'react-icons/fa';
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees';
import { pricewithDiscount } from '../utils/PriceWithDiscount';
import AddToCartButton from '../components/AddToCartButton';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';
import { useGlobalContext } from '../provider/GlobalProvider';
import { useMagicCheckout } from '../hooks/useMagicCheckout';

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
      <div className="px-5 py-5">
        <p className="text-sm font-semibold text-stone-900">Product specifications</p>
        <p className="text-sm text-stone-600 leading-relaxed mt-1">
          Fabric, saree length, blouse-piece and close-up details are available on request. Please message us on WhatsApp before ordering if you would like us to confirm any detail for this piece.
        </p>
      </div>
    );
  }

  return (
    <dl className="px-5 py-2">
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

const TRUST_BADGES = [
  { icon: FaMedal, label: 'Quality checked', sub: 'Inspected before dispatch', bg: 'bg-amber-50', ic: 'text-amber-700' },
  { icon: FaTruck, label: 'Pan-India delivery', sub: 'Securely packed for transit', bg: 'bg-rose-50', ic: 'text-rose-700' },
  { icon: FaShieldAlt, label: 'Cash on Delivery', sub: 'Available at checkout', bg: 'bg-amber-50', ic: 'text-amber-700' },
  { icon: FaWhatsapp, label: 'Personal assistance', sub: 'Product help on WhatsApp', bg: 'bg-emerald-50', ic: 'text-emerald-700' },
];

const SERVICE_POINTS = [
  'Every saree is checked before it is packed for dispatch.',
  'Product photographs are presented to show the drape and detailing as clearly as possible; slight colour variation can occur due to lighting and screen settings.',
  'For fabric, length, blouse-piece or close-up confirmation, our team can assist you on WhatsApp before you order.',
];

const ProductDisplayPage = () => {
  const params = useParams();
  const productId = params?.product?.split('-')?.slice(-1)[0];
  const [data, setData] = useState({ name: '', image: [] });
  const [image, setImage] = useState(0);
  const [galleryMedia, setGalleryMedia] = useState('image');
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

  const mainImageSrc = selectedVariant?.image 
      ? selectedVariant.image 
      : (data?.image?.[image] || null);
  const showingVideo = galleryMedia === 'video' && Boolean(data?.video) && !selectedVariant?.image;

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
    if (!data?.image || data.image.length <= 1 || galleryMedia === 'video' || selectedVariant?.image) return;
    const iv = setInterval(() => setImage(prev => (prev + 1) % data.image.length), 4500);
    return () => clearInterval(iv);
  }, [data?.image, galleryMedia, selectedVariant?.image]);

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
        ...SummaryApi.toggleWishlist,
        data: { productId }
      });
      if (res.data.success) {
        setWishlisted(!wishlisted);
        toast.success(res.data.message || (wishlisted ? 'Removed from wishlist' : 'Added to wishlist'));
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
      navigate('/login');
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
    if (!data?.image?.length || selectedVariant?.image || showingVideo) return;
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
          <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-2 text-xs font-medium text-stone-500">
            <Link to="/" className="hover:text-rose-700">Home</Link>
            <span aria-hidden="true">/</span>
            <Link to="/categories" className="hover:text-rose-700">Collections</Link>
            <span aria-hidden="true">/</span>
            <span className="max-w-[260px] truncate text-stone-800">{data?.name}</span>
          </nav>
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
            {showingVideo ? (
              <video
                key={data.video}
                src={data.video}
                poster={data.videoPoster || data.image?.[0] || undefined}
                className="w-full h-auto aspect-[4/5] sm:aspect-[3/4] object-cover bg-[#1e2d20]"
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
                className="w-full h-auto aspect-[4/5] sm:aspect-[3/4] object-cover cursor-zoom-in transition-transform duration-700 group-hover:scale-[1.03]"
                onClick={() => setLightboxOpen(true)}
              />
            ) : (
              <div className="w-full aspect-[4/5] sm:aspect-[3/4] bg-rose-50/50 flex items-center justify-center text-rose-300">
                <span className="text-sm">Image unavailable</span>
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
              aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              aria-pressed={wishlisted}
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

            {showingVideo ? (
              <div className="absolute bottom-4 left-4 bg-[#1e2d20]/85 backdrop-blur-md text-white text-xs font-semibold pl-3 pr-3.5 py-2 rounded-full shadow-lg flex items-center gap-1.5 border border-white/20 pointer-events-none">
                <FaPlay className="text-[10px]" /> Product video
              </div>
            ) : (
              <button 
                onClick={() => setLightboxOpen(true)} 
                className="absolute bottom-4 left-4 bg-stone-900/80 backdrop-blur-md text-white text-xs font-semibold pl-3 pr-3.5 py-2 rounded-full shadow-lg flex items-center gap-1.5 hover:bg-stone-900 active:scale-95 transition-all duration-300 border border-white/20"
              >
                <FaExpand className="text-xs" /> View full image
              </button>
            )}

            {!showingVideo && !selectedVariant?.image && data?.image?.length > 1 && (
              <>
                <button onClick={() => moveGallery(-1)} aria-label="Previous image" className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-amber-100 flex items-center justify-center text-stone-800 hover:scale-105 active:scale-95 transition"><FaAngleLeft /></button>
                <button onClick={() => moveGallery(1)} aria-label="Next image" className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-amber-100 flex items-center justify-center text-stone-800 hover:scale-105 active:scale-95 transition"><FaAngleRight /></button>
                <span className="absolute top-4 left-1/2 -translate-x-1/2 z-10 bg-stone-950/55 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full backdrop-blur">{image + 1} / {data.image.length}</span>
              </>
            )}
            {!showingVideo && !selectedVariant?.image && data?.image?.length > 1 && (
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 z-10">
                {data?.image?.map((_, i) => (
                  <div key={i} className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${i === image ? 'bg-white w-4' : 'bg-white/50'}`} />
                ))}
              </div>
            )}
          </div>

          {(data?.video || (!selectedVariant?.image && data?.image?.length > 1)) && (
            <div className="relative">
              <div ref={imageContainer} className="flex gap-3 overflow-x-auto pb-2 scroll-smooth no-scrollbar">
                {data?.video && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVariantIndex(null);
                      setGalleryMedia('video');
                    }}
                    aria-label="Play product video"
                    aria-pressed={showingVideo}
                    className={`relative w-20 h-24 min-w-[80px] rounded-2xl overflow-hidden border-2 transition-all duration-300 flex-shrink-0 bg-[#1e2d20] ${showingVideo ? 'border-[#789575] ring-2 ring-[#E5E8CE] shadow-lg' : 'border-amber-100 opacity-90 hover:opacity-100 hover:border-[#789575]'}`}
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
                      if (selectedVariantIndex !== null) setSelectedVariantIndex(null);
                      setGalleryMedia('image');
                      setImage(index);
                    }}
                    className={`w-20 h-24 min-w-[80px] rounded-2xl overflow-hidden border-2 transition-all duration-300 flex-shrink-0 bg-white ${!showingVideo && !selectedVariant?.image && index === image ? 'border-rose-700 ring-2 ring-rose-100 shadow-lg' : 'border-amber-100 opacity-75 hover:opacity-100 hover:border-rose-300'}`}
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
              <span className="text-sm text-gray-500">Selected option:</span>
              <div className="w-20 h-20 rounded-xl overflow-hidden border-2 border-rose-500 ring-2 ring-rose-200 shadow-md">
                <img src={selectedVariant.image} alt={selectedVariant.name} className="w-full h-full object-cover" />
              </div>
              <button 
                onClick={() => { setGalleryMedia('image'); setSelectedVariantIndex(null); }} 
                className="text-xs text-rose-500 hover:text-rose-700 font-medium underline"
              >
                View all images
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
          
          <p className="text-sm sm:text-base text-stone-500 -mt-2 leading-relaxed">
            {displayUnit} · Curated by Akshara Collection for festive and occasion dressing.
          </p>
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
                  ({data?.reviewCount || totalReviews} customer rating{(data?.reviewCount || totalReviews) !== 1 ? 's' : ''})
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
                ) : 'Select an option:'}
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
                      onClick={() => { setGalleryMedia('image'); setSelectedVariantIndex(isActive ? null : index); }}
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
                            No image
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
                  Limited availability · Only {selectedVariant.stock} left in this option
                </p>
              )}
            </div>
          )}

          <section className="rounded-[1.75rem] bg-white/90 backdrop-blur border border-amber-100 p-5 sm:p-6 shadow-[0_18px_50px_rgba(79,107,78,0.08)]">
            <p className="text-[11px] font-semibold tracking-[0.2em] uppercase text-rose-700">Price</p>
            <div className="flex items-end gap-3 flex-wrap mt-2">
              <span className="font-serif text-4xl sm:text-5xl font-semibold text-stone-950">{DisplayPriceInRupees(displayPrice)}</span>
              {showDiscount && (
                <>
                  <span className="text-lg text-stone-400 line-through mb-1.5">{DisplayPriceInRupees(data?.price)}</span>
                  <span className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-100 px-3 py-1.5 rounded-full mb-1.5">{data?.discount}% off</span>
                </>
              )}
            </div>
            <p className="text-xs text-stone-500 mt-2">Inclusive of all taxes. Delivery charges, if applicable, are shown at checkout before you confirm your order.</p>

            <div className="mt-5 rounded-2xl border border-amber-100 bg-[#f7f8ec] p-4">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-full bg-rose-700 text-white flex items-center justify-center flex-shrink-0"><FaShieldAlt /></span>
                <span>
                  <span className="block text-sm font-bold text-stone-950">Secure checkout by Razorpay</span>
                  <span className="block text-xs text-stone-500 mt-1 leading-relaxed">Address, delivery and payment are completed in the secure Razorpay Magic Checkout popup. Online payment and Cash on Delivery are shown there when available for your order.</span>
                </span>
                <FaLock className="text-emerald-600 mt-1 flex-shrink-0" />
              </div>
            </div>
          </section>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pt-2">
            {displayStock > 0 ? (
              <span className="flex items-center gap-1.5 text-emerald-600 text-sm font-medium bg-emerald-50 px-3 py-1.5 rounded-full">
                <FaCheckCircle /> In stock
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-rose-600 text-sm font-medium bg-rose-50 px-3 py-1.5 rounded-full">
                <FaTimesCircle /> Currently unavailable
              </span>
            )}
            
            {displayStock > 0 && displayStock <= 5 && (
              <span className="text-xs text-amber-800 font-medium bg-amber-50 border border-amber-100 px-3 py-1 rounded-full">Limited availability · Only {displayStock} left</span>
            )}
          </div>

          {displayStock > 0 ? (
            <div className="space-y-3">
              <button onClick={handleBuyNow} disabled={buyNowLoading} className="w-full h-14 rounded-full bg-rose-700 hover:bg-rose-800 disabled:opacity-70 text-white font-bold tracking-wide shadow-xl shadow-rose-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2">
                <FaBolt /> {buyNowLoading ? 'Opening secure checkout…' : 'Buy Now'}
              </button>
              <AddToCartButton premium data={{ ...data, price: displayPrice, stock: displayStock, variant: selectedVariant, variantImage: selectedVariant?.image }} />
            </div>
          ) : (
            <div className="space-y-3">
              <button disabled className="w-full py-3 bg-gray-200 text-gray-500 rounded-xl font-semibold cursor-not-allowed">
                Currently Unavailable
              </button>
              {whatsappProductUrl ? (
                <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 w-full py-3 border-2 border-rose-500 text-rose-600 rounded-xl font-semibold hover:bg-rose-50 transition-colors">
                  <FaWhatsapp /> Ask About Availability
                </a>
              ) : (
                <p className="text-center text-sm text-stone-500 bg-stone-50 p-3 rounded-xl">Please check back soon or contact Akshara Collection for availability.</p>
              )}
            </div>
          )}

          {whatsappProductUrl && (
            <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 w-full h-12 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold text-sm shadow-sm hover:bg-emerald-100 active:scale-[0.98] transition-all">
              <FaWhatsapp className="text-lg" /> Ask on WhatsApp
            </a>
          )}

          <div className="bg-white p-5 rounded-3xl border border-amber-100 shadow-sm">
            <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2 mb-2">
              <FaMapMarkerAlt className="text-rose-400" /> Delivery availability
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
              <p className="text-xs text-gray-400 mt-2">Enter your PIN code to check delivery availability and charges for your area.</p>
            )}
            {pincodeResult && (
              <div className={`mt-3 p-3 rounded-xl text-sm ${pincodeResult.available ? 'bg-emerald-50 border border-emerald-200' : 'bg-rose-50 border border-rose-200'}`}>
                {pincodeResult.available ? (
                  <div>
                    <p className="font-semibold text-emerald-700 flex items-center gap-1.5"><FaCheckCircle /> Delivery available</p>
                    <p className="text-emerald-600 text-xs">Estimated: {pincodeResult.estimatedTime}{pincodeResult.zoneName ? ` · ${pincodeResult.zoneName}` : ''}</p>
                    <p className="text-emerald-600 text-xs">{pincodeResult.deliveryCharge === 0 ? 'Free delivery' : `Delivery: ₹${pincodeResult.deliveryCharge}`}</p>
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-rose-700 flex items-center gap-1.5"><FaTimesCircle /> Standard delivery available</p>
                    <p className="text-rose-600 text-xs">Estimated: {outsideDeliveryTime}</p>
                    <p className="text-rose-600 text-xs">Delivery charges, if applicable, will be shown at checkout.</p>
                  </div>
                )}
              </div>
            )}
          </div>

          <section className="bg-gradient-to-r from-[#f7f8ec] to-rose-50/70 p-5 rounded-3xl border border-amber-100 shadow-sm">
            <h2 className="font-serif text-xl font-semibold text-stone-950 flex items-center gap-2">
              <FaGem className="text-amber-700" /> The Akshara Collection promise
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm text-stone-600 leading-relaxed">
              {SERVICE_POINTS.map((point) => (
                <li key={point} className="flex gap-2.5">
                  <FaCheckCircle className="text-rose-600 mt-0.5 flex-shrink-0" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>

          <div className="grid grid-cols-2 gap-2">
            {TRUST_BADGES.map(({ icon: Icon, label, sub, bg, ic }) => (
              <div key={label} className={`flex items-center gap-2.5 p-3.5 rounded-2xl ${bg} border border-white shadow-sm`}>
                <Icon className={`${ic} text-sm flex-shrink-0`} />
                <div>
                  <p className="text-xs font-semibold text-gray-800">{label}</p>
                  <p className="text-[10px] text-gray-500 leading-snug">{sub}</p>
                </div>
              </div>
            ))}
          </div>

          {/* ============ COLLAPSIBLE DESCRIPTION SECTIONS ============ */}
          <section className="bg-white rounded-[1.75rem] border border-amber-100 shadow-sm overflow-hidden">
            <div className="px-5 pt-5">
              <p className="text-[11px] font-semibold tracking-[0.2em] uppercase text-rose-700">Product information</p>
              <h2 className="font-serif text-2xl font-semibold text-stone-950 mt-1">About this saree</h2>
              <p className="text-sm text-stone-600 leading-relaxed mt-3">{(data?.description && data.description.trim().length >= 25 ? data.description : 'A carefully selected saree from the Akshara Collection festive and occasion edit, chosen for graceful draping and timeless styling.')}</p>
            </div>
            <div className="mt-3 border-t border-amber-50">
              <ProductDescriptionTabs data={data} />
            </div>
          </section>

          <section className="bg-white rounded-[1.75rem] border border-amber-100 shadow-sm overflow-hidden divide-y divide-amber-50">
            <CollapsibleSection title="Delivery & payment" defaultOpen>
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>We deliver across India. Your delivery charge and estimated delivery time are confirmed during checkout for your PIN code.</p>
                <p>Payment is completed through Razorpay Magic Checkout. Available online-payment and Cash on Delivery options are shown in the secure checkout popup.</p>
                <Link to="/page/shipping-policy" className="inline-block font-semibold text-rose-700 hover:underline">Read the shipping policy</Link>
              </div>
            </CollapsibleSection>
            <CollapsibleSection title="Returns & exchange">
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>Please review the return and exchange conditions before ordering, including eligibility, timelines and the condition in which the saree must be returned.</p>
                <Link to="/page/return-policy" className="inline-block font-semibold text-rose-700 hover:underline">Read the return policy</Link>
              </div>
            </CollapsibleSection>
            <CollapsibleSection title="Care & assistance">
              <div className="text-sm text-stone-600 leading-relaxed space-y-2">
                <p>Follow the care instructions provided with your saree. If you are unsure about fabric care, blouse-piece details, length or styling, message us before ordering and we will be happy to help.</p>
                {whatsappProductUrl && (
                  <a href={whatsappProductUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold text-rose-700 hover:underline">
                    <FaWhatsapp /> Ask Akshara Collection on WhatsApp
                  </a>
                )}
              </div>
            </CollapsibleSection>
          </section>
        </div>
      </div>

      {/* ============ REVIEWS SECTION ============ */}
      <div id="reviews-section" className="mt-16 sm:mt-20 pt-10 border-t border-amber-100">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <h2 className="font-serif text-3xl font-semibold text-stone-950 flex items-center gap-2">
            <FaCommentDots className="text-rose-400" /> Customer reviews
            <span className="text-sm font-normal text-gray-500">({totalReviews})</span>
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500">Sort reviews:</span>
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

        {totalReviews > 0 && (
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

        )}

        {reviewsLoading ? (
          <div className="text-center py-8 text-gray-400">Loading customer reviews…</div>
        ) : sortedReviews.length > 0 ? (
          <div>
            {/* Horizontal scrollable review cards */}
            <div className="flex gap-3 overflow-x-auto scrollbar-none pb-2 -mx-1 px-1">
              {sortedReviews.slice(0, 10).map((review, idx) => (
                <div key={idx} className="flex-shrink-0 w-72 sm:w-80 bg-white p-5 rounded-[1.5rem] border border-amber-100 shadow-sm">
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
          <div className="text-center py-10 text-stone-500 bg-white/80 rounded-[1.75rem] border border-amber-100">No customer reviews yet for this saree. Reviews from confirmed customers will appear here.</div>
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
              <p className="text-[10px] text-rose-700 font-medium">Secure checkout</p>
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