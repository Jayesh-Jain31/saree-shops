import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

const cleanCategoryName = (name) => String(name || '')
  .trim()
  .replace(/\s+/g, ' ')
  .split(' ')
  .filter(Boolean)
  .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
  .join(' ')

const SareeRailHero = ({ categories = [], loading = false, onSelectCategory }) => {
  const [progress, setProgress] = useState(0)
  const [hovered, setHovered] = useState(-1)

  const heroRef = useRef(null)
  const railRef = useRef(null)
  const trackRef = useRef(null)
  const pieceRefs = useRef([])
  const setWidthRef = useRef(0)
  const dragRef = useRef(null)
  const suppressClickRef = useRef(false)
  const inertiaRef = useRef(null)
  const swayTimerRef = useRef(null)
  const lastScrollRef = useRef({ left: 0, time: 0 })

  const railItems = useMemo(() => (
    (Array.isArray(categories) ? categories : [])
      .map((category, index) => ({
        category,
        railIndex: index,
        displayName: cleanCategoryName(category?.name) || 'Saree Collection',
        image: String(category?.image || '').trim(),
      }))
      .filter(({ category, displayName }) => category?._id || displayName)
  ), [categories])

  // Render several identical category sets and keep the scroll position in
  // the middle sets. Shifting by exactly one set width is visually seamless,
  // so the rail loops forever in both directions with no blank end space.
  const copyCount = railItems.length <= 3 ? 9 : 5
  const middleCopy = Math.floor(copyCount / 2)
  const loopItems = useMemo(() => (
    Array.from({ length: copyCount }, (_, copyIndex) => (
      railItems.map((item) => ({
        ...item,
        copyIndex,
        categoryIndex: item.railIndex,
        railIndex: copyIndex * railItems.length + item.railIndex,
      }))
    )).flat()
  ), [copyCount, railItems])
  const categorySignature = railItems
    .map(({ category, displayName }) => category?._id || displayName)
    .join('|')

  const measureSetWidth = useCallback(() => {
    const first = pieceRefs.current[0]
    const secondSetFirst = pieceRefs.current[railItems.length]
    if (!first || !secondSetFirst || railItems.length < 2) return 0
    const width = secondSetFirst.offsetLeft - first.offsetLeft
    if (width > 0) setWidthRef.current = width
    return width > 0 ? width : 0
  }, [railItems.length])

  const normalizeLoop = useCallback(() => {
    const rail = railRef.current
    const setWidth = setWidthRef.current || measureSetWidth()
    if (!rail || !setWidth || railItems.length < 2) return 0
    let delta = 0
    if (rail.scrollLeft < setWidth) delta = setWidth
    else if (rail.scrollLeft >= (copyCount - 1) * setWidth) delta = -setWidth
    if (delta) rail.scrollLeft += delta
    return delta
  }, [copyCount, measureSetWidth, railItems.length])

  const updateRailGeometry = useCallback(() => {
    const hero = heroRef.current
    const rail = railRef.current
    if (!hero || !rail) return

    const heroRect = hero.getBoundingClientRect()
    const setWidth = setWidthRef.current || measureSetWidth()
    if (setWidth) {
      const positionInSet = ((rail.scrollLeft % setWidth) + setWidth) % setWidth
      setProgress(positionInSet / setWidth)
    } else {
      const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth)
      setProgress(maxScroll ? Math.min(1, Math.max(0, rail.scrollLeft / maxScroll)) : 0)
    }

    const sag = window.innerWidth <= 640 ? 18 : 34
    pieceRefs.current.forEach((piece) => {
      if (!piece) return
      const rect = piece.getBoundingClientRect()
      const centre = rect.left + rect.width / 2 - heroRect.left
      const t = heroRect.width ? (centre - heroRect.width / 2) / (heroRect.width / 2) : 0
      const y = sag * Math.max(0, 1 - Math.min(1, Math.abs(t)) ** 2)
      piece.style.setProperty('--rail-y', `${y}px`)
    })
  }, [measureSetWidth])

  // Start on the middle copy; on resize keep the same relative position
  // within a category set so the visible categories do not jump.
  useEffect(() => {
    const rail = railRef.current
    if (!rail || loading || railItems.length < 2) return undefined
    let frame = requestAnimationFrame(() => {
      const setWidth = measureSetWidth()
      if (setWidth) {
        rail.scrollLeft = middleCopy * setWidth
        lastScrollRef.current = { left: rail.scrollLeft, time: performance.now() }
      }
      updateRailGeometry()
    })

    const handleResize = () => {
      const oldWidth = setWidthRef.current
      const positionInSet = oldWidth
        ? (((rail.scrollLeft % oldWidth) + oldWidth) % oldWidth) / oldWidth
        : 0
      const newWidth = measureSetWidth()
      if (newWidth && oldWidth && Math.abs(newWidth - oldWidth) > 1) {
        rail.scrollLeft = middleCopy * newWidth + positionInSet * newWidth
        lastScrollRef.current = { left: rail.scrollLeft, time: performance.now() }
      }
      updateRailGeometry()
    }
    window.addEventListener('resize', handleResize)
    const observer = typeof ResizeObserver !== 'undefined' && trackRef.current
      ? new ResizeObserver(handleResize)
      : null
    if (observer && trackRef.current) observer.observe(trackRef.current)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', handleResize)
      observer?.disconnect()
    }
    // categorySignature identifies the actual category set; railItems identity
    // alone may change on parent re-renders without the categories changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categorySignature, loading, middleCopy, measureSetWidth, updateRailGeometry])

  useEffect(() => {
    const frame = requestAnimationFrame(updateRailGeometry)
    window.addEventListener('resize', updateRailGeometry)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', updateRailGeometry)
    }
  }, [railItems.length, loading, updateRailGeometry])

  useEffect(() => () => {
    if (inertiaRef.current) cancelAnimationFrame(inertiaRef.current)
    if (swayTimerRef.current) clearTimeout(swayTimerRef.current)
  }, [])

  const handleScroll = () => {
    const rail = railRef.current
    if (!rail) return
    // Shift by one identical set before measuring velocity, and shift the
    // previous position by the same amount so the loop jump is not read
    // as a huge flick (which would make the pieces sway wildly).
    const loopDelta = normalizeLoop()
    if (loopDelta) lastScrollRef.current.left += loopDelta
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
      normalizeLoop()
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
    // If the loop shifted the scroll position by one set, shift the drag
    // origin too; otherwise the next pointer move would undo the loop.
    const loopDelta = normalizeLoop()
    if (loopDelta) drag.startScroll += loopDelta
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

  const selectCategory = (category, displayName) => {
    if (suppressClickRef.current) return
    onSelectCategory?.(category?._id, category?.name || displayName)
  }

  return (
    <section ref={heroRef} className='ak-category-rail' aria-label='Shop sarees by category'>
      <div className='ak-rail-glow ak-rail-glow-one' aria-hidden='true' />
      <div className='ak-rail-glow ak-rail-glow-two' aria-hidden='true' />

      <div className='ak-rail-copy'>
        <p className='ak-rail-eyebrow'>
          <span>All Categories</span>
          <i aria-hidden='true' />
          <span>Festive &amp; Occasion</span>
        </p>
        <h3>
          <span>Drapes</span> <span>that</span> <span>hang</span> <em>right.</em>
        </h3>
        <p className='ak-rail-subcopy'>Slide along the rail and choose your saree category.</p>
      </div>

      <svg className='ak-rail-curve' viewBox='0 0 1000 92' preserveAspectRatio='none' aria-hidden='true'>
        <defs>
          <linearGradient id='akCategoryRailGold' x1='0' y1='0' x2='0' y2='1'>
            <stop offset='0%' stopColor='#e9dcbc' />
            <stop offset='45%' stopColor='#c2a877' />
            <stop offset='100%' stopColor='#7f6743' />
          </linearGradient>
        </defs>
        <path d='M-10 22 Q500 96 1010 22' fill='none' stroke='rgba(80,60,35,.14)' strokeWidth='5' transform='translate(0 5)' />
        <path d='M-10 22 Q500 96 1010 22' fill='none' stroke='url(#akCategoryRailGold)' strokeWidth='5' strokeLinecap='round' />
        <path d='M-10 20 Q500 94 1010 20' fill='none' stroke='rgba(255,247,226,.9)' strokeWidth='1.4' strokeLinecap='round' />
      </svg>

      {loading && !railItems.length ? (
        <div className='ak-rail-loading' aria-label='Loading saree categories'>
          {Array.from({ length: 7 }).map((_, index) => <span key={index} style={{ animationDelay: `${index * 70}ms` }} />)}
        </div>
      ) : railItems.length ? (
        <>
          <div
            ref={railRef}
            className='ak-rail-scroll'
            role='region'
            aria-label='Saree categories on a rail. Drag or use arrow keys to browse.'
            tabIndex={0}
            onScroll={handleScroll}
            onKeyDown={handleRailKeyDown}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
          >
            <div ref={trackRef} className='ak-rail-track'>
              {loopItems.map(({ category, railIndex, categoryIndex, copyIndex, displayName, image }) => {
                const isMainCopy = copyIndex === middleCopy
                const neighbourOffset = hovered < 0
                  ? 0
                  : Math.sign(railIndex - hovered) * [0, 18, 9, 4][Math.min(Math.abs(railIndex - hovered), 3)]

                return (
                  <div
                    key={`${copyIndex}-${category?._id || displayName}-${categoryIndex}`}
                    ref={(node) => { pieceRefs.current[railIndex] = node }}
                    className='ak-rail-piece'
                    aria-hidden={isMainCopy ? undefined : true}
                    style={{ '--neighbour-x': `${neighbourOffset}px`, animationDelay: `${Math.min(categoryIndex, 12) * 55}ms` }}
                  >
                    <div className='ak-rail-sway'>
                      <button
                        type='button'
                        className='ak-rail-card'
                        tabIndex={isMainCopy ? undefined : -1}
                        onClick={() => selectCategory(category, displayName)}
                        onMouseEnter={() => setHovered(railIndex)}
                        onMouseLeave={() => setHovered(-1)}
                        onFocus={() => setHovered(railIndex)}
                        onBlur={() => setHovered(-1)}
                        aria-label={`Shop ${displayName}`}
                      >
                        <span className='ak-hanger' aria-hidden='true'>
                          <span className='ak-hook' />
                          <span className='ak-hanger-bar' />
                        </span>
                        <span className='ak-rail-image-wrap'>
                          {image ? (
                            <img
                              src={image}
                              alt={isMainCopy ? displayName : ''}
                              loading={isMainCopy && categoryIndex < 4 ? 'eager' : 'lazy'}
                              draggable='false'
                            />
                          ) : (
                            <span className='ak-category-placeholder' aria-hidden='true'>
                              <strong>{displayName.charAt(0)}</strong>
                              <small>{displayName}</small>
                            </span>
                          )}
                          <span className='ak-rail-shade' aria-hidden='true' />
                          <span
                            className='ak-category-tag'
                            style={{ transform: `rotate(${[-4, 3, -2, 4, -3, 2][categoryIndex % 6]}deg)` }}
                          >
                            <i aria-hidden='true' />
                            {displayName}
                          </span>
                        </span>
                        <span className='ak-rail-name'>{displayName}</span>
                        <span className='ak-rail-shop'>Shop category →</span>
                      </button>
                      <span className='ak-rail-shadow' aria-hidden='true' />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className='ak-rail-footer'>
            <p><span aria-hidden='true' /> Drag the rail · tap a category</p>
            <div className='ak-rail-progress' aria-hidden='true'>
              <span style={{ left: `${progress * 58}%` }} />
            </div>
            <div className='ak-rail-controls'>
              <button type='button' onClick={() => scrollRail(-1)} aria-label='Previous categories'>‹</button>
              <button type='button' onClick={() => scrollRail(1)} aria-label='Next categories'>›</button>
            </div>
          </div>
        </>
      ) : (
        <div className='ak-rail-empty'>
          <p>Saree categories are taking a moment to load.</p>
        </div>
      )}

      <div className='ak-rail-view-all'>
        <Link to='/categories'>View All Categories <span aria-hidden='true'>→</span></Link>
      </div>

      <style>{`
        .ak-category-rail {
          position: relative;
          overflow: hidden;
          isolation: isolate;
          max-width: 100%;
          margin-top: 1.25rem;
          border-top: 1px solid rgba(120,149,117,.2);
          border-bottom: 1px solid rgba(120,149,117,.2);
          background:
            radial-gradient(circle at 50% -8rem, rgba(255,255,255,.95), transparent 34rem),
            linear-gradient(180deg, #f7f8ec 0%, #eef1dc 58%, #e5e8ce 100%);
          color: #1e2d20;
          padding: clamp(2rem, 4vw, 3.4rem) 0 1.35rem;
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
        .ak-rail-copy h3 {
          margin-top: .7rem; font-family: Georgia, 'Times New Roman', serif;
          font-size: clamp(2.35rem, 5.4vw, 4.4rem); line-height: .98; letter-spacing: -.045em; font-weight: 600;
        }
        .ak-rail-copy h3 span:nth-child(2) { color: #4f6b4e; }
        .ak-rail-copy h3 span:nth-child(3) { color: #789575; }
        .ak-rail-copy h3 em {
          font-style: normal;
          background: linear-gradient(90deg, #789575, #b7a06f);
          -webkit-background-clip: text; background-clip: text; color: transparent;
        }
        .ak-rail-subcopy { margin: .75rem auto 0; max-width: 38rem; color: #5f7160; font-size: clamp(.9rem, 1.7vw, 1.02rem); }
        .ak-rail-curve {
          position: absolute; z-index: 1; left: 0; right: 0;
          top: clamp(11.2rem, 20vw, 15.5rem); width: 100%; height: clamp(4.2rem, 8vw, 6.4rem);
          pointer-events: none;
        }
        .ak-rail-scroll {
          --rail-sway: 0deg;
          position: relative; z-index: 2; overflow-x: auto; overflow-y: hidden;
          max-width: 100%; scrollbar-width: none; cursor: grab; overscroll-behavior-x: contain;
          -webkit-overflow-scrolling: touch; touch-action: pan-x pan-y;
          outline: none;
        }
        .ak-rail-scroll::-webkit-scrollbar { display: none; }
        .ak-rail-scroll:active { cursor: grabbing; }
        .ak-rail-scroll:focus-visible { box-shadow: inset 0 0 0 2px #789575; }
        .ak-rail-track {
          display: flex; align-items: flex-start; gap: clamp(.7rem, 1.7vw, 1.45rem);
          width: max-content; min-width: 100%; padding: clamp(3.5rem, 6vw, 4.8rem) clamp(1rem, 4vw, 4rem) 1rem;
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
          width: 100%; height: 100%; object-fit: cover; object-position: center; display: block;
          transform: scale(1.015); transition: transform .55s cubic-bezier(.22,1,.36,1);
          user-select: none;
        }
        .ak-category-placeholder {
          width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
          gap: .65rem; padding: 1rem; text-align: center; color: #4f6b4e;
          background: radial-gradient(circle at 50% 32%, #f7f8ec, #dfe7c8 58%, #b7c69c);
        }
        .ak-category-placeholder strong { font-family: Georgia, 'Times New Roman', serif; font-size: 3.4rem; line-height: 1; }
        .ak-category-placeholder small { font-size: .82rem; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
        .ak-rail-shade {
          position: absolute; inset: 0; pointer-events: none;
          background: linear-gradient(180deg, rgba(255,255,255,.08), transparent 34%, rgba(30,45,32,.2));
        }
        .ak-category-tag {
          position: absolute; z-index: 4; left: .55rem; right: .55rem; bottom: .65rem;
          display: inline-flex; align-items: center; justify-content: center; gap: .38rem;
          min-height: 2rem; padding: .42rem .55rem; border-radius: .35rem;
          background: rgba(251,247,234,.96); color: #2f4230;
          font-size: clamp(.72rem, 1.35vw, .86rem); font-weight: 800; line-height: 1.15;
          box-shadow: 0 5px 14px rgba(60,45,30,.22);
        }
        .ak-category-tag i { flex: 0 0 auto; width: .38rem; height: .38rem; border-radius: 999px; background: #d8c9a8; box-shadow: inset 0 0 0 1px #b9ae9c; }
        .ak-rail-name {
          display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
          min-height: 2.35rem; margin-top: .75rem; padding: 0 .25rem;
          font-family: Georgia, 'Times New Roman', serif; font-size: 1.02rem; font-weight: 700; line-height: 1.18; color: #2f4230;
        }
        .ak-rail-shop { display: block; margin-top: .18rem; color: #789575; font-size: .74rem; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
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
          display: flex; gap: 1rem; overflow: hidden; padding: 4.8rem clamp(1rem, 4vw, 4rem) 2.2rem;
        }
        .ak-rail-loading span {
          flex: 0 0 clamp(8.4rem, 14.5vw, 12.6rem); aspect-ratio: 3 / 4.65; border-radius: 1.2rem;
          background: linear-gradient(110deg, rgba(120,149,117,.16), rgba(255,255,255,.62), rgba(120,149,117,.16));
          background-size: 220% 100%; animation: akRailPulse 1.25s ease-in-out infinite;
        }
        .ak-rail-empty { position: relative; z-index: 3; text-align: center; padding: 4.6rem 1rem 2.4rem; color: #4f6b4e; }
        .ak-rail-view-all { position: relative; z-index: 3; text-align: center; padding: .65rem 1rem 0; }
        .ak-rail-view-all a {
          display: inline-flex; align-items: center; gap: .45rem; padding: .78rem 1.35rem; border-radius: 999px;
          background: #2f4230; color: #f7f8ec; font-weight: 800; box-shadow: 0 12px 26px rgba(47,66,48,.18);
        }
        .ak-rail-view-all a:focus-visible { outline: 2px solid #789575; outline-offset: 3px; }
        @keyframes akRailDrop {
          from { opacity: 0; transform: translateY(calc(var(--rail-y) - 2.4rem)); filter: blur(5px); }
          to { opacity: 1; transform: translateY(var(--rail-y)); filter: blur(0); }
        }
        @keyframes akRailPulse { 0% { background-position: 120% 0; } 100% { background-position: -120% 0; } }
        @media (max-width: 640px) {
          .ak-category-rail { padding-top: 1.8rem; }
          .ak-rail-copy h3 { font-size: clamp(2.25rem, 12vw, 3.35rem); }
          .ak-rail-curve { top: 13.4rem; height: 4.4rem; }
          .ak-rail-track { gap: .75rem; padding: 3.9rem 1rem .8rem; }
          .ak-rail-piece { flex-basis: 8.15rem; }
          .ak-rail-name { font-size: .94rem; }
          .ak-category-tag { left: .42rem; right: .42rem; bottom: .5rem; font-size: .74rem; }
          .ak-rail-footer { grid-template-columns: 1fr auto; }
          .ak-rail-footer p { font-size: .78rem; }
          .ak-rail-progress { display: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ak-rail-piece, .ak-rail-loading span { animation: none !important; }
          .ak-rail-sway, .ak-rail-card, .ak-rail-image-wrap, .ak-rail-image-wrap img,
          .ak-rail-progress span, .ak-rail-controls button { transition: none !important; }
          .ak-rail-sway { transform: none !important; }
        }
      `}</style>
    </section>
  )
}

export default SareeRailHero
