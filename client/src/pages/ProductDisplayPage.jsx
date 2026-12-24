import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import BackButton from '../components/BackButton';
import ProductQA from '../components/ProductQA';
import YouMayAlsoLike from '../components/YouMayAlsoLike';
import RecentlyViewed from '../components/RecentlyViewed';
import SummaryApi from '../common/SummaryApi';
import Axios from '../utils/Axios';
import AxiosToastError from '../utils/AxiosToastError';
import { FaAngleRight, FaAngleLeft, FaXmark, FaExpand } from 'react-icons/fa6';
import { FaHeart, FaRegHeart, FaWhatsapp, FaLink, FaShareAlt, FaTruck, FaShieldAlt, FaMedal, FaBolt, FaMapMarkerAlt, FaCheckCircle, FaTimesCircle, FaStar, FaRegStar, FaCheckDouble, FaTag, FaFire, FaLeaf, FaFeatherAlt, FaMagic, FaGem, FaCommentDots, FaChevronDown, FaChevronUp } from 'react-icons/fa';
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees';
import { pricewithDiscount } from '../utils/PriceWithDiscount';
import AddToCartButton from '../components/AddToCartButton';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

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
  const [, setLoading] = useState(false);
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

  const fetchProductDetails = async () => {
    try {
      const response = await Axios({
        ...SummaryApi.getProductDetails,
        data: { productId }
      });
      if (response.data.success && response.data.data) {
        setData(response.data.data);
        addToRecentlyViewed(response.data.data);
      }
    } catch (error) {
      AxiosToastError(error);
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
    fetchProductDetails();
    fetchReviewDist();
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
  const hasTrustworthyPrice = Number(displayPrice) >= 199;
  const showDiscount = !selectedVariant && data?.discount > 0 && data?.discount <= 70 && hasTrustworthyPrice;
  const displayUnit = data?.unit && !/^\d+$/.test(String(data.unit).trim()) ? data.unit : 'Premium festive & occasion edit';
  const totalReviews = reviews.length;
  const sortedReviews = [...reviews].sort((a, b) => {
    if (reviewSort === 'highest') return (b.rating || 0) - (a.rating || 0);
    if (reviewSort === 'lowest') return (a.rating || 0) - (b.rating || 0);
    return new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0);
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 font-sans bg-gradient-to-b from-[#fffaf3] via-white to-rose-50/40">
      <BackButton />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 mt-4">
        
        {/* ============ LEFT: IMAGES ============ */}
        <div className="space-y-4">
          <div className="relative rounded-[2rem] overflow-hidden bg-[#fffaf3] shadow-2xl shadow-rose-100 border border-amber-100 ring-1 ring-white group">
            {mainImageSrc ? (
              <img 
                src={mainImageSrc} 
                alt={selectedVariant?.name || data?.name || ''} 
                className="w-full h-auto aspect-[3/4] object-cover cursor-zoom-in transition-transform duration-700 group-hover:scale-105"
                onClick={() => setLightboxOpen(true)}
              />
            ) : (
              <div className="w-full aspect-[3/4] bg-rose-50/50 flex items-center justify-center text-rose-300">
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
                    className={`w-20 h-20 min-w-[80px] rounded-xl overflow-hidden border-2 transition-all duration-300 flex-shrink-0 ${index === image ? 'border-rose-500 ring-2 ring-rose-200 shadow-md' : 'border-gray-200 opacity-70 hover:opacity-100 hover:border-rose-300'}`}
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
        <div className="space-y-5 lg:pt-2">
          {isBestseller && (
            <div className="inline-flex items-center gap-1.5 bg-amber-50 text-amber-800 text-[11px] font-semibold tracking-[0.16em] uppercase px-3.5 py-1.5 rounded-full border border-amber-200/70">
              <FaGem className="text-amber-600" /> Curated Edit
            </div>
          )}

          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-stone-900 leading-tight tracking-tight">{data?.name}</h1>
          
          <p className="text-sm text-stone-500 -mt-2 tracking-wide">{displayUnit}</p>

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

          <div className="rounded-3xl bg-gradient-to-br from-[#fffaf3] to-rose-50/70 border border-amber-100 px-5 py-4 shadow-sm">
            {hasTrustworthyPrice ? (
              <>
                <div className="flex items-end gap-3 flex-wrap">
                  <span className="font-serif text-3xl sm:text-4xl font-semibold text-stone-900">{DisplayPriceInRupees(displayPrice)}</span>
                  {showDiscount && (
                    <>
                      <span className="text-base text-stone-400 line-through mb-1">{DisplayPriceInRupees(data?.price)}</span>
                      <span className="text-xs font-semibold text-rose-700 bg-white/80 border border-rose-100 px-2.5 py-1 rounded-full mb-1">Save {data?.discount}%</span>
                    </>
                  )}
                </div>
                <p className="text-xs text-stone-500 mt-1">Inclusive of all taxes · Cash on delivery available</p>
              </>
            ) : (
              <>
                <p className="font-serif text-2xl font-semibold text-stone-900">Price on request</p>
                <p className="text-xs text-stone-500 mt-1">Message us on WhatsApp to confirm the latest price and availability.</p>
              </>
            )}
          </div>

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
            <AddToCartButton premium data={{ ...data, price: displayPrice, stock: displayStock, variant: selectedVariant, variantImage: selectedVariant?.image }} />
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

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2.5 text-stone-700 bg-white p-3.5 rounded-2xl border border-amber-100 shadow-sm">
              <FaTruck className="text-amber-700" /> Pan-India delivery
            </div>
            <div className="flex items-center gap-2.5 text-stone-700 bg-white p-3.5 rounded-2xl border border-rose-100 shadow-sm">
              <FaShieldAlt className="text-rose-700" /> Cash on Delivery
            </div>
          </div>

          <div className="bg-gradient-to-r from-[#fffaf3] to-rose-50/70 p-5 rounded-3xl border border-amber-100 shadow-sm">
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
          {data?.description && (
            <div className="bg-white rounded-3xl border border-amber-100 shadow-sm overflow-hidden">
              <ProductDescriptionTabs data={data} />
            </div>
          )}
        </div>
      </div>

      {/* ============ REVIEWS SECTION ============ */}
      <div id="reviews-section" className="mt-16 pt-8 border-t border-rose-100">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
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

        <div className="bg-white p-6 rounded-2xl border border-rose-100/50 shadow-sm mb-8">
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
                <div key={idx} className="flex-shrink-0 w-72 sm:w-80 bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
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
          <div className="text-center py-8 text-gray-400 bg-white rounded-2xl border border-rose-100/50">No reviews yet. Be the first to review!</div>
        )}
      </div>

      <YouMayAlsoLike productId={data?._id} />
      <RecentlyViewed />
      <ProductQA productId={data?._id} />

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