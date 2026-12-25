import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Axios from '../utils/Axios'
import SummaryApi from '../common/SummaryApi'
import AddToCartButton from './AddToCartButton'
import { DisplayPriceInRupees } from '../utils/DisplayPriceInRupees'
import { pricewithDiscount } from '../utils/PriceWithDiscount'
import { valideURLConvert } from '../utils/valideURLConvert'

const productImage = (product) => product?.videoPoster || product?.image?.[0] || ''
const productUrl = (product) => `/product/${valideURLConvert(product?.name || 'saree')}-${product?._id}`
const isInStock = (product) => {
  if (product?.stock === null || product?.stock === undefined) return true
  if (Number(product.stock) > 0) return true
  return Array.isArray(product?.variants) && product.variants.some((variant) => Number(variant?.stock) > 0)
}
const displayUnit = (product) => {
  const unit = String(product?.unit || '').trim()
  return unit && !/^\d+$/.test(unit) ? unit : 'Premium saree edit'
}

const SareeRailHero = () => {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [selected, setSelected] = useState(null)
  const [progress, setProgress] = useState(0)
  const [hovered, setHovered] = useState(-1)

  const heroRef = useRef(null)
  const railRef = useRef(null)
  const pieceRefs = useRef([])
  const dragRef = useRef(null)
  const suppressClickRef = useRef(false)
  const inertiaRef = useRef(null)
  const swayTimerRef = useRef(null)
  const lastScrollRef = useRef({ left: 0, time: 0 })
  const closeButtonRef = useRef(null)

  useEffect(() => {
    const controller = new AbortController()

    const fetchProducts = async () => {
      try {
        setLoading(true)
        setLoadError(false)
        const response = await Axios({
          ...SummaryApi.getProduct,
          params: { page: 1, limit: 20 },
          data: { page: 1, limit: 20 },
          signal: controller.signal,
        })
        const payload = response.data?.data
        const list = Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload)
            ? payload
            : Array.isArray(response.data?.products)
              ? response.data.products
              : []

        setProducts(
          list.filter((product) => (
            product?._id &&
            product.publish !== false &&
            isInStock(product) &&
            Number(product.price) > 0 &&
            productImage(product)
          )).slice(0, 20)
        )
      } catch (error) {
        if (error?.code !== 'ERR_CANCELED') setLoadError(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    fetchProducts()
    return () => controller.abort()
  }, [])

  const railItems = useMemo(() => {
    if (!products.length) return []
    return Array.from({ length: 20 }, (_, index) => ({
      product: products[index % products.length],
      railIndex: index,
    }))
  }, [products])

  const updateRailGeometry = useCallback(() => {
    const hero = heroRef.current
    const rail = railRef.current
    if (!hero || !rail) return

    const heroRect = hero.getBoundingClientRect()
    const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth)
    setProgress(maxScroll ? Math.min(1, Math.max(0, rail.scrollLeft / maxScroll)) : 0)

    const sag = window.innerWidth <= 640 ? 18 : 34
    pieceRefs.current.forEach((piece) => {
      if (!piece) return
      const rect = piece.getBoundingClientRect()
      const centre = rect.left + rect.width / 2 - heroRect.left
      const t = heroRect.width ? (centre - heroRect.width / 2) / (heroRect.width / 2) : 0
      const y = sag * Math.max(0, 1 - Math.min(1, Math.abs(t)) ** 2)
      piece.style.setProperty('--rail-y', `${y}px`)
    })
  }, [])

  useEffect(() => {
    const frame = requestAnimationFrame(updateRailGeometry)
    window.addEventListener('resize', updateRailGeometry)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', updateRailGeometry)
    }
  }, [railItems.length, updateRailGeometry])

  useEffect(() => () => {
    if (inertiaRef.current) cancelAnimationFrame(inertiaRef.current)
    if (swayTimerRef.current) clearTimeout(swayTimerRef.current)
  }, [])

  useEffect(() => {
    if (!selected) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [selected])

  const handleScroll = () => {
    const rail = railRef.current
    if (!rail) return
    const now = performance.now()
    const previous = lastScrollRef.current
    const elapsed = Math.max(16, now - previous.time)
    const velocity = (rail.scrollLeft - previous.left) / elapsed
    lastScrollRef.current = { left: rail.scrollLeft, time: now }

    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const sway = Math.max(-4, Math.min(4, -velocity * 2.4))
      rail.style.setProperty('--rail-sway', `${sway}deg`)
      if (swayTimerRef.current) clearTimeout(swayTimerRef.current)
      swayTimerRef.current = setTimeout(() => rail.style.setProperty('--rail-sway', '0deg'), 130)
    }
    updateRailGeometry()
  }

  const stopInertia = () => {
    if (inertiaRef.current) cancelAnimationFrame(inertiaRef.current)
    inertiaRef.current = null
  }

  const startInertia = (initialVelocity) => {
    const rail = railRef.current
    if (!rail || Math.abs(initialVelocity) < 0.08) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let velocity = Math.max(-2.4, Math.min(2.4, initialVelocity))
    let previousTime = performance.now()
    const step = (now) => {
      const elapsed = Math.min(32, now - previousTime)
      previousTime = now
      rail.scrollLeft += velocity * elapsed
      velocity *= Math.pow(0.94, elapsed / 16.667)
      if (Math.abs(velocity) > 0.025) {
        inertiaRef.current = requestAnimationFrame(step)
      } else {
        inertiaRef.current = null
      }
    }
    inertiaRef.current = requestAnimationFrame(step)
  }

  const handlePointerDown = (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    const rail = railRef.current
    if (!rail) return
    stopInertia()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: rail.scrollLeft,
      lastX: event.clientX,
      lastTime: performance.now(),
      velocity: 0,
      moved: false,
    }
  }

  const handlePointerMove = (event) => {
    const drag = dragRef.current
    const rail = railRef.current
    if (!drag || !rail || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    if (Math.abs(dx) > 6 && !drag.moved) {
      drag.moved = true
      rail.setPointerCapture?.(event.pointerId)
      setHovered(-1)
    }
    if (!drag.moved) return

    const now = performance.now()
    const elapsed = Math.max(1, now - drag.lastTime)
    drag.velocity = -(event.clientX - drag.lastX) / elapsed
    drag.lastX = event.clientX
    drag.lastTime = now
    rail.scrollLeft = drag.startScroll - dx * 1.08
  }

  const finishDrag = (event) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (drag.moved) {
      suppressClickRef.current = true
      window.setTimeout(() => { suppressClickRef.current = false }, 0)
      startInertia(drag.velocity)
    }
  }

  const scrollRail = (direction) => {
    const rail = railRef.current
    if (!rail) return
    stopInertia()
    rail.scrollBy({
      left: direction * Math.min(520, rail.clientWidth * 0.72),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  const handleRailKeyDown = (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      scrollRail(1)
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      scrollRail(-1)
    }
  }

  const openQuickView = (product) => {
    if (suppressClickRef.current) return
    setSelected(product)
  }

  const selectedPrice = selected ? pricewithDiscount(selected.price, selected.discount) : 0
  const selectedHasDiscount = Boolean(selected?.discount) && selectedPrice < Number(selected?.price)

  return (
    <section ref={heroRef} className='ak-rail-hero' aria-label='Akshara Collection saree rail'>
      <div className='ak-rail-glow ak-rail-glow-one' aria-hidden='true' />
      <div className='ak-rail-glow ak-rail-glow-two' aria-hidden='true' />

      <div className='ak-rail-copy'>
        <p className='ak-rail-eyebrow'>
          <span>New Collection</span>
          <i aria-hidden='true' />
          <span>Festive &amp; Occasion</span>
        </p>
        <h1>
          <span>Drapes</span> <span>that</span> <span>hang</span> <em>right.</em>
        </h1>
        <p className='ak-rail-subcopy'>Timeless sarees, crafted with grace — slide along the rail and look closer.</p>
      </div>

      <svg className='ak-rail-curve' viewBox='0 0 1000 92' preserveAspectRatio='none' aria-hidden='true'>
        <defs>
          <linearGradient id='akRailGold' x1='0' y1='0' x2='0' y2='1'>
            <stop offset='0%' stopColor='#e9dcbc' />
            <stop offset='45%' stopColor='#c2a877' />
            <stop offset='100%' stopColor='#7f6743' />
          </linearGradient>
        </defs>
        <path d='M-10 22 Q500 96 1010 22' fill='none' stroke='rgba(80,60,35,.14)' strokeWidth='5' transform='translate(0 5)' />
        <path d='M-10 22 Q500 96 1010 22' fill='none' stroke='url(#akRailGold)' strokeWidth='5' strokeLinecap='round' />
        <path d='M-10 20 Q500 94 1010 20' fill='none' stroke='rgba(255,247,226,.9)' strokeWidth='1.4' strokeLinecap='round' />
      </svg>

      {loading ? (
        <div className='ak-rail-loading' aria-label='Loading sarees'>
          {Array.from({ length: 7 }).map((_, index) => <span key={index} style={{ animationDelay: `${index * 70}ms` }} />)}
        </div>
      ) : railItems.length ? (
        <>
          <div
            ref={railRef}
            className='ak-rail-scroll'
            role='region'
            aria-label='Hanging sarees. Drag or use arrow keys to browse.'
            tabIndex={0}
            onScroll={handleScroll}
            onKeyDown={handleRailKeyDown}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
          >
            <div className='ak-rail-track'>
              {railItems.map(({ product, railIndex }) => {
                const price = pricewithDiscount(product.price, product.discount)
                const neighbourOffset = hovered < 0
                  ? 0
                  : Math.sign(railIndex - hovered) * [0, 18, 9, 4][Math.min(Math.abs(railIndex - hovered), 3)]

                return (
                  <div
                    key={`${product._id}-${railIndex}`}
                    ref={(node) => { pieceRefs.current[railIndex] = node }}
                    className='ak-rail-piece'
                    style={{ '--neighbour-x': `${neighbourOffset}px`, animationDelay: `${Math.min(railIndex, 12) * 55}ms` }}
                  >
                    <div className='ak-rail-sway'>
                      <button
                        type='button'
                        className='ak-rail-card'
                        onClick={() => openQuickView(product)}
                        onMouseEnter={() => setHovered(railIndex)}
                        onMouseLeave={() => setHovered(-1)}
                        onFocus={() => setHovered(railIndex)}
                        onBlur={() => setHovered(-1)}
                        aria-label={`Look closer at ${product.name}, ${DisplayPriceInRupees(price)}`}
                      >
                        <span className='ak-hanger' aria-hidden='true'>
                          <span className='ak-hook' />
                          <span className='ak-hanger-bar' />
                        </span>
                        <span className='ak-rail-image-wrap'>
                          <img src={productImage(product)} alt={product.name} loading={railIndex < 5 ? 'eager' : 'lazy'} draggable='false' />
                          <span className='ak-rail-shade' aria-hidden='true' />
                          {product.video && <span className='ak-video-mark' aria-hidden='true'>▶ Video</span>}
                        </span>
                        <span className='ak-price-tag' style={{ transform: `rotate(${[-5, 4, -3, 6, -4, 3][railIndex % 6]}deg)` }}>
                          <i aria-hidden='true' />
                          {DisplayPriceInRupees(price)}
                        </span>
                        <span className='ak-rail-name'>{product.name}</span>
                      </button>
                      <span className='ak-rail-shadow' aria-hidden='true' />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className='ak-rail-footer'>
            <p><span aria-hidden='true' /> Drag the rail · tap a saree to look closer</p>
            <div className='ak-rail-progress' aria-hidden='true'>
              <span style={{ left: `${progress * 58}%` }} />
            </div>
            <div className='ak-rail-controls'>
              <button type='button' onClick={() => scrollRail(-1)} aria-label='Previous sarees'>‹</button>
              <button type='button' onClick={() => scrollRail(1)} aria-label='Next sarees'>›</button>
            </div>
          </div>
        </>
      ) : (
        <div className='ak-rail-empty'>
          <p>{loadError ? 'The collection is taking a moment to load.' : 'New sarees are being prepared for the rail.'}</p>
          <Link to='/categories'>Explore the Collection</Link>
        </div>
      )}

      {selected && (
        <div className='ak-rail-modal-backdrop' role='presentation' onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelected(null)
        }}>
          <div className='ak-rail-modal' role='dialog' aria-modal='true' aria-label={`Quick view of ${selected.name}`}>
            <button ref={closeButtonRef} type='button' className='ak-rail-close' onClick={() => setSelected(null)} aria-label='Close quick view'>Close ×</button>
            <div className='ak-rail-modal-media'>
              {selected.video ? (
                <video src={selected.video} poster={productImage(selected) || undefined} controls playsInline preload='metadata' aria-label={`${selected.name} video`} />
              ) : (
                <img src={productImage(selected)} alt={selected.name} />
              )}
            </div>
            <div className='ak-rail-modal-copy'>
              <p className='ak-rail-modal-eyebrow'>{displayUnit(selected)}</p>
              <h2>{selected.name}</h2>
              <div className='ak-rail-modal-price'>
                <strong>{DisplayPriceInRupees(selectedPrice)}</strong>
                {selectedHasDiscount && (
                  <>
                    <del>{DisplayPriceInRupees(selected.price)}</del>
                    <span>Save {selected.discount}%</span>
                  </>
                )}
              </div>
              <p className='ak-rail-stock'>
                {selected.stock === null || selected.stock === undefined
                  ? 'Available to order'
                  : Number(selected.stock) <= 5
                    ? `Only ${selected.stock} left`
                    : 'In stock'}
              </p>
              {selected.description && <p className='ak-rail-description'>{selected.description}</p>}
              <AddToCartButton data={selected} premium />
              <Link className='ak-rail-view-link' to={productUrl(selected)}>View product page <span aria-hidden='true'>→</span></Link>
              <p className='ak-rail-modal-note'>Pan-India delivery · Cash on Delivery available</p>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .ak-rail-hero {
          position: relative;
          overflow: hidden;
          isolation: isolate;
          background:
            radial-gradient(circle at 50% -8rem, rgba(255,255,255,.95), transparent 34rem),
            linear-gradient(180deg, #f7f8ec 0%, #eef1dc 58%, #e5e8ce 100%);
          color: #1e2d20;
          padding: clamp(2.4rem, 5vw, 4.5rem) 0 1.4rem;
        }
        .ak-rail-glow { position: absolute; border-radius: 999px; filter: blur(60px); pointer-events: none; z-index: -1; }
        .ak-rail-glow-one { width: 28rem; height: 28rem; left: -10rem; top: 8rem; background: rgba(120,149,117,.24); }
        .ak-rail-glow-two { width: 24rem; height: 24rem; right: -8rem; top: 2rem; background: rgba(194,168,119,.22); }
        .ak-rail-copy { position: relative; z-index: 3; text-align: center; padding: 0 1rem; pointer-events: none; }
        .ak-rail-eyebrow {
          display: flex; align-items: center; justify-content: center; gap: .85rem;
          font-size: clamp(.62rem, 1.4vw, .78rem); font-weight: 700; letter-spacing: .2em;
          text-transform: uppercase; color: #4f6b4e;
        }
        .ak-rail-eyebrow i { width: 1px; height: 1rem; background: #b7c69c; }
        .ak-rail-copy h1 {
          margin-top: .8rem; font-family: Georgia, 'Times New Roman', serif;
          font-size: clamp(2.65rem, 6.4vw, 5.4rem); line-height: .98; letter-spacing: -.045em; font-weight: 600;
        }
        .ak-rail-copy h1 span:nth-child(2) { color: #4f6b4e; }
        .ak-rail-copy h1 span:nth-child(3) { color: #789575; }
        .ak-rail-copy h1 em {
          font-style: normal;
          background: linear-gradient(90deg, #789575, #b7a06f);
          -webkit-background-clip: text; background-clip: text; color: transparent;
        }
        .ak-rail-subcopy { margin: .9rem auto 0; max-width: 38rem; color: #5f7160; font-size: clamp(.9rem, 1.7vw, 1.05rem); }
        .ak-rail-curve {
          position: absolute; z-index: 1; left: 0; right: 0;
          top: clamp(13.5rem, 24vw, 19rem); width: 100%; height: clamp(4.2rem, 8vw, 6.4rem);
          pointer-events: none;
        }
        .ak-rail-scroll {
          --rail-sway: 0deg;
          position: relative; z-index: 2; overflow-x: auto; overflow-y: hidden;
          scrollbar-width: none; cursor: grab; overscroll-behavior-x: contain;
          -webkit-overflow-scrolling: touch; touch-action: pan-x pan-y;
          outline: none;
        }
        .ak-rail-scroll::-webkit-scrollbar { display: none; }
        .ak-rail-scroll:active { cursor: grabbing; }
        .ak-rail-scroll:focus-visible { box-shadow: inset 0 0 0 2px #789575; }
        .ak-rail-track {
          display: flex; align-items: flex-start; gap: clamp(.7rem, 1.7vw, 1.45rem);
          width: max-content; min-width: 100%; padding: clamp(3.7rem, 7vw, 5.4rem) clamp(1rem, 4vw, 4rem) 1rem;
        }
        .ak-rail-piece {
          --rail-y: 0px; --neighbour-x: 0px;
          flex: 0 0 clamp(8.4rem, 14.5vw, 12.6rem);
          transform: translateY(var(--rail-y));
          animation: akRailDrop .62s cubic-bezier(.2,.9,.3,1) backwards;
        }
        .ak-rail-sway {
          transform: rotate(var(--rail-sway));
          transform-origin: 50% 0;
          transition: transform .45s cubic-bezier(.2,.9,.3,1);
        }
        .ak-rail-card {
          position: relative; display: block; width: 100%; text-align: center;
          transform: translateX(var(--neighbour-x));
          transition: transform .42s cubic-bezier(.22,1,.36,1);
          -webkit-tap-highlight-color: transparent;
        }
        .ak-rail-card:focus-visible { outline: 2px solid #789575; outline-offset: 5px; border-radius: 1.4rem; }
        .ak-hanger { position: relative; display: block; height: 2.65rem; margin-bottom: -.25rem; z-index: 3; }
        .ak-hook {
          position: absolute; left: 50%; top: -.1rem; width: 1rem; height: 1.45rem;
          border: 2px solid #8a6d43; border-bottom: 0; border-radius: 999px 999px 0 0;
          transform: translateX(-50%) rotate(8deg);
        }
        .ak-hook::after {
          content: ''; position: absolute; left: 50%; top: 1.32rem; width: 2px; height: .72rem;
          background: #6f5636; transform: translateX(-50%);
        }
        .ak-hanger-bar {
          position: absolute; left: 50%; bottom: .08rem; width: 72%; height: .72rem;
          transform: translateX(-50%);
          background: linear-gradient(180deg, #5b4030, #34231b);
          clip-path: polygon(50% 0, 100% 100%, 94% 100%, 50% 24%, 6% 100%, 0 100%);
          filter: drop-shadow(0 2px 2px rgba(52,35,27,.22));
        }
        .ak-rail-image-wrap {
          position: relative; display: block; aspect-ratio: 3 / 4.65; overflow: hidden;
          border-radius: 1.15rem 1.15rem 1.6rem 1.6rem;
          background: #e5e8ce; border: 1px solid rgba(120,149,117,.28);
          box-shadow: 0 24px 38px rgba(47,66,48,.16);
          transform-origin: 50% 0;
          transition: transform .42s cubic-bezier(.22,1,.36,1), box-shadow .42s ease;
        }
        .ak-rail-image-wrap img {
          width: 100%; height: 100%; object-fit: cover; display: block;
          transform: scale(1.015); transition: transform .55s cubic-bezier(.22,1,.36,1);
          user-select: none;
        }
        .ak-rail-shade {
          position: absolute; inset: 0;
          background: linear-gradient(180deg, rgba(255,255,255,.08), transparent 34%, rgba(30,45,32,.18));
        }
        .ak-video-mark {
          position: absolute; left: .65rem; bottom: .65rem; padding: .28rem .55rem; border-radius: 999px;
          background: rgba(30,45,32,.78); color: #f7f8ec; font-size: .65rem; font-weight: 700; letter-spacing: .06em;
        }
        .ak-price-tag {
          position: absolute; z-index: 4; left: -.35rem; top: 4.15rem;
          display: inline-flex; align-items: center; gap: .3rem;
          padding: .34rem .55rem .34rem .45rem; border-radius: .28rem;
          background: #fbf7ea; color: #2f4230; font-size: .72rem; font-weight: 800;
          box-shadow: 0 4px 12px rgba(60,45,30,.2);
        }
        .ak-price-tag i { width: .38rem; height: .38rem; border-radius: 999px; background: #d8c9a8; box-shadow: inset 0 0 0 1px #b9ae9c; }
        .ak-rail-name {
          display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
          min-height: 2.35rem; margin-top: .75rem; padding: 0 .25rem;
          font-family: Georgia, 'Times New Roman', serif; font-size: .98rem; font-weight: 600; line-height: 1.18; color: #2f4230;
        }
        .ak-rail-shadow {
          display: block; width: 72%; height: 1rem; margin: .35rem auto 0; border-radius: 999px;
          background: radial-gradient(closest-side, rgba(70,52,34,.18), transparent);
        }
        @media (hover: hover) {
          .ak-rail-card:hover .ak-rail-image-wrap,
          .ak-rail-card:focus-visible .ak-rail-image-wrap {
            transform: translateY(.45rem) scale(1.055) rotateY(-4deg);
            box-shadow: 0 34px 52px rgba(47,66,48,.24);
          }
          .ak-rail-card:hover img, .ak-rail-card:focus-visible img { transform: scale(1.08); }
        }
        .ak-rail-footer {
          position: relative; z-index: 3; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
          gap: 1rem; padding: .35rem clamp(1rem, 4vw, 4rem) .4rem; color: #5f7160; font-size: .86rem;
        }
        .ak-rail-footer p { display: flex; align-items: center; gap: .7rem; }
        .ak-rail-footer p span { width: 1.7rem; height: 1px; background: #789575; }
        .ak-rail-progress { position: relative; width: min(9rem, 28vw); height: 2px; background: #cfd8ba; overflow: hidden; }
        .ak-rail-progress span { position: absolute; top: 0; width: 42%; height: 100%; background: #2f4230; transition: left .12s linear; }
        .ak-rail-controls { justify-self: end; display: flex; gap: .5rem; }
        .ak-rail-controls button {
          width: 2.35rem; height: 2.35rem; border-radius: 999px; border: 1px solid rgba(120,149,117,.45);
          background: rgba(247,248,236,.82); color: #2f4230; font-size: 1.35rem; line-height: 1;
          transition: background .2s ease, transform .2s ease;
        }
        .ak-rail-controls button:hover, .ak-rail-controls button:focus-visible { background: #fff; transform: translateY(-1px); outline: 2px solid rgba(120,149,117,.45); outline-offset: 2px; }
        .ak-rail-loading {
          display: flex; gap: 1rem; overflow: hidden; padding: 5.2rem clamp(1rem, 4vw, 4rem) 2.4rem;
        }
        .ak-rail-loading span {
          flex: 0 0 clamp(8.4rem, 14.5vw, 12.6rem); aspect-ratio: 3 / 4.65; border-radius: 1.2rem;
          background: linear-gradient(110deg, rgba(120,149,117,.16), rgba(255,255,255,.62), rgba(120,149,117,.16));
          background-size: 220% 100%; animation: akRailPulse 1.25s ease-in-out infinite;
        }
        .ak-rail-empty { position: relative; z-index: 3; text-align: center; padding: 5rem 1rem 3rem; color: #4f6b4e; }
        .ak-rail-empty a {
          display: inline-flex; margin-top: 1rem; padding: .75rem 1.35rem; border-radius: 999px;
          background: #2f4230; color: #f7f8ec; font-weight: 700;
        }
        .ak-rail-modal-backdrop {
          position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 1rem;
          background: rgba(30,45,32,.58); backdrop-filter: blur(10px);
          animation: akRailFade .28s ease both;
        }
        .ak-rail-modal {
          position: relative; width: min(58rem, 100%); max-height: calc(100dvh - 2rem); overflow: auto;
          display: grid; grid-template-columns: minmax(0, .92fr) minmax(0, 1.08fr);
          border-radius: 2rem; background: #fbfcf4; box-shadow: 0 36px 90px rgba(30,45,32,.34);
          animation: akRailModalIn .42s cubic-bezier(.22,1,.36,1) both;
        }
        .ak-rail-close {
          position: absolute; z-index: 2; right: 1rem; top: 1rem; padding: .55rem .9rem; border-radius: 999px;
          border: 1px solid rgba(120,149,117,.5); background: rgba(247,248,236,.94); color: #2f4230; font-weight: 700;
        }
        .ak-rail-close:focus-visible, .ak-rail-view-link:focus-visible { outline: 2px solid #789575; outline-offset: 3px; }
        .ak-rail-modal-media { min-height: 34rem; background: #e5e8ce; }
        .ak-rail-modal-media img, .ak-rail-modal-media video { width: 100%; height: 100%; max-height: calc(100dvh - 2rem); object-fit: cover; display: block; }
        .ak-rail-modal-copy { padding: clamp(1.6rem, 4vw, 3rem); align-self: center; }
        .ak-rail-modal-eyebrow { font-size: .7rem; font-weight: 800; letter-spacing: .22em; text-transform: uppercase; color: #789575; }
        .ak-rail-modal-copy h2 {
          margin-top: .65rem; font-family: Georgia, 'Times New Roman', serif;
          font-size: clamp(2rem, 4vw, 3.25rem); line-height: 1.02; letter-spacing: -.035em; color: #1e2d20;
        }
        .ak-rail-modal-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: .65rem; margin-top: 1.15rem; }
        .ak-rail-modal-price strong { font-size: 1.55rem; color: #2f4230; }
        .ak-rail-modal-price del { color: #8a9788; }
        .ak-rail-modal-price span { padding: .25rem .55rem; border-radius: 999px; background: #e5e8ce; color: #4f6b4e; font-size: .75rem; font-weight: 800; }
        .ak-rail-stock { margin-top: .55rem; color: #4f6b4e; font-weight: 700; }
        .ak-rail-description { margin: 1rem 0 1.4rem; color: #5f7160; line-height: 1.65; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
        .ak-rail-view-link {
          display: inline-flex; gap: .45rem; margin-top: 1rem; color: #2f4230; font-weight: 800;
          text-decoration: underline; text-underline-offset: .3rem;
        }
        .ak-rail-modal-note { margin-top: 1.4rem; padding-top: 1rem; border-top: 1px solid #dfe5cc; color: #6c7d6c; font-size: .86rem; }
        @keyframes akRailDrop {
          from { opacity: 0; transform: translateY(calc(var(--rail-y) - 2.4rem)); filter: blur(5px); }
          to { opacity: 1; transform: translateY(var(--rail-y)); filter: blur(0); }
        }
        @keyframes akRailPulse { 0% { background-position: 120% 0; } 100% { background-position: -120% 0; } }
        @keyframes akRailFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes akRailModalIn { from { opacity: 0; transform: translateY(1.2rem) scale(.985); } to { opacity: 1; transform: none; } }
        @media (max-width: 640px) {
          .ak-rail-hero { padding-top: 2rem; }
          .ak-rail-copy h1 { font-size: clamp(2.45rem, 13vw, 3.7rem); }
          .ak-rail-curve { top: 16rem; height: 4.4rem; }
          .ak-rail-track { gap: .75rem; padding: 4.15rem 1rem .8rem; }
          .ak-rail-piece { flex-basis: 8.15rem; }
          .ak-rail-name { font-size: .9rem; }
          .ak-rail-footer { grid-template-columns: 1fr auto; }
          .ak-rail-footer p { font-size: .78rem; }
          .ak-rail-progress { display: none; }
          .ak-rail-modal-backdrop { padding: .65rem; align-items: end; }
          .ak-rail-modal { grid-template-columns: 1fr; max-height: calc(100dvh - 1.3rem); border-radius: 1.55rem; }
          .ak-rail-modal-media { min-height: 0; height: min(46dvh, 25rem); }
          .ak-rail-modal-media img, .ak-rail-modal-media video { max-height: none; }
          .ak-rail-modal-copy { padding: 1.35rem; }
          .ak-rail-description { -webkit-line-clamp: 3; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ak-rail-piece, .ak-rail-loading span, .ak-rail-modal-backdrop, .ak-rail-modal { animation: none !important; }
          .ak-rail-sway, .ak-rail-card, .ak-rail-image-wrap, .ak-rail-image-wrap img,
          .ak-rail-progress span, .ak-rail-controls button { transition: none !important; }
          .ak-rail-sway { transform: none !important; }
        }
      `}</style>
    </section>
  )
}

export default SareeRailHero
