import { useTranslation } from 'react-i18next';
import React, { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { wooApi, WooProduct, WooVariation } from '../services/woo';
import { decodeHtmlEntities } from '../utils/format';
import { getOptimizedImageUrl } from '../utils/image';
import { ShoppingCart, Star, ShieldCheck, Truck, Check } from 'lucide-react';
import { ProductReviews } from '../components/ProductReviews';
import { WhatsAppAgents } from '../components/FooterAndNav';

export const getOptionLabel = (opt: any): string => {
  if (opt === null || opt === undefined) return '';
  if (typeof opt === 'object') {
    return String(opt.name || opt.label || opt.value || opt.slug || '');
  }
  return String(opt);
};

export const normalizeAttrVal = (val?: any): string => {
  if (val === null || val === undefined) return '';
  const str = getOptionLabel(val);
  try {
    const normalized = typeof str.normalize === 'function' ? str.normalize('NFD') : str;
    return normalized
      .replace(/&nbsp;/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/%[0-9a-f]{2}/gi, '')
      .replace(/[\u0300-\u036f]/g, '') // remove diacritics / accents
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF\u0400-\u04FF\u0600-\u06FF\u4E00-\u9FFF]/g, '');
  } catch {
    return String(str).toLowerCase().trim();
  }
};

export const getCanonicalAttrName = (attr?: { id?: number; name?: string; slug?: string } | string, productAttributes?: any[]): string => {
  if (!attr) return '';
  const rawName = typeof attr === 'string' ? attr : (attr.name || attr.slug || '');
  if (!rawName) return '';
  if (!productAttributes || !Array.isArray(productAttributes)) return rawName;
  const rawClean = rawName.replace(/^pa_/, '');
  const parent = productAttributes.find(pa => 
    pa && (
      (typeof attr === 'object' && attr.id && pa.id !== 0 && pa.id === attr.id) ||
      normalizeAttrVal(pa.name) === normalizeAttrVal(rawName) ||
      normalizeAttrVal(pa.slug) === normalizeAttrVal(rawName) ||
      normalizeAttrVal(pa.name) === normalizeAttrVal(rawClean) ||
      normalizeAttrVal(pa.slug) === normalizeAttrVal(rawClean) ||
      normalizeAttrVal(`pa_${pa.name}`) === normalizeAttrVal(rawName) ||
      normalizeAttrVal(`pa_${pa.slug}`) === normalizeAttrVal(rawName)
    )
  );
  return parent && parent.name ? parent.name : rawName;
};

export const getSafeHtml = (desc: any): string => {
  if (!desc) return '';
  if (typeof desc === 'string') return desc;
  if (typeof desc === 'object' && typeof desc.rendered === 'string') return desc.rendered;
  return String(desc);
};


export const ProductPage = () => {
  const { t, i18n } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const [product, setProduct] = useState<WooProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariations, setSelectedVariations] = useState<Record<string, string>>({});
  const [variationsData, setVariationsData] = useState<WooVariation[]>([]);
  const [activeTab, setActiveTab] = useState<'description' | 'reviews'>('description');
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [loadedImages, setLoadedImages] = useState<Record<string, boolean>>({});
  const [showStickyAdd, setShowStickyAdd] = useState(false);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const [isAdded, setIsAdded] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const addToCartRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const imageGalleryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observerAdd = new IntersectionObserver(
      ([entry]) => {
        // Show sticky button only when the target is NOT visible
        setShowStickyAdd(!entry.isIntersecting);
      },
      { threshold: 0 }
    );
    if (addToCartRef.current) {
      observerAdd.observe(addToCartRef.current);
    }

    const observerHeader = new IntersectionObserver(
      ([entry]) => {
        if (entry.boundingClientRect.bottom < 0) {
            setShowStickyHeader(true);
        } else {
            setShowStickyHeader(false);
        }
      },
      { threshold: 0 }
    );
    if (imageGalleryRef.current) {
      observerHeader.observe(imageGalleryRef.current);
    }

    return () => {
        observerAdd.disconnect();
        observerHeader.disconnect();
    };
  }, [product]);

  useEffect(() => {
    if (slug) {
      setLoading(true);
      setError(null);
      setSelectedImageIndex(0);
      wooApi.getProductBySlug(slug).then(data => {
        if (!data) {
          setError("Product not found");
          setLoading(false);
          return;
        }
        setProduct(data);
        // Initialize default variations if any
        if (data.type === 'variable' && data.attributes) {
           const initialVars: Record<string, string> = {};
           if (data.default_attributes && data.default_attributes.length > 0) {
             data.default_attributes.forEach(attr => {
               const canonicalName = getCanonicalAttrName(attr, data.attributes);
               let exactOption = attr.option;
               const parentAttr = data.attributes?.find(pa => pa && ((attr.id && pa.id !== 0 && pa.id === attr.id) || normalizeAttrVal(pa.name) === normalizeAttrVal(attr.name)));
               if (parentAttr && parentAttr.options) {
                  const normOption = normalizeAttrVal(attr.option);
                  const match = parentAttr.options.find(opt => normalizeAttrVal(opt) === normOption);
                  if (match) exactOption = match;
               }
               if (canonicalName) {
                 initialVars[canonicalName] = exactOption;
               }
             });
           }
           setSelectedVariations(initialVars);
           wooApi.getProductVariations(data.id).then(vars => {
             const safeVars = Array.isArray(vars) ? vars : [];
             setVariationsData(safeVars);
             // Validate if initialVars actually matches a real configured variation
             if (safeVars.length > 0 && Object.keys(initialVars).length > 0) {
               const isValid = safeVars.some(v => 
                 v && Array.isArray(v.attributes) && v.attributes.every(attr => {
                   if (!attr || attr.option === "") return true;
                   const canonical = getCanonicalAttrName(attr, data.attributes);
                   const sel = initialVars[canonical] || (attr.name ? initialVars[attr.name] : undefined);
                   return sel && normalizeAttrVal(sel) === normalizeAttrVal(attr.option);
                 })
               );
               if (!isValid) {
                 setSelectedVariations({});
               }
             }
           }).catch(err => {
             console.error("Failed to load variations:", err);
             setVariationsData([]);
           });
        }
        setLoading(false);
      }).catch(err => {
        setError(err.message || 'Failed to load product');
        setLoading(false);
      });
    }
  }, [slug, i18n.language]);

  const variationAttributes = React.useMemo(() => {
    if (product?.type !== 'variable' || !product.attributes || !Array.isArray(product.attributes)) return [];
    return product.attributes.filter(a => {
      if (!a) return false;
      if (a.variation === false) return false;
      const opts = Array.isArray(a.options)
        ? a.options
        : typeof a.options === 'string'
          ? (a.options as string).split(/[|,]/).map(s => s.trim()).filter(Boolean)
          : [];
      return opts.length > 0;
    }).map(a => {
      const opts = Array.isArray(a.options)
        ? a.options
        : typeof a.options === 'string'
          ? (a.options as string).split(/[|,]/).map(s => s.trim()).filter(Boolean)
          : [];
      return {
        ...a,
        options: opts
      };
    });
  }, [product]);

  // Helper to find selected value for an attribute in a tolerant, case-insensitive way
  const findSelectedVal = React.useCallback((attr: any, selections: Record<string, string>): string | undefined => {
    if (!attr) return undefined;
    const canonicalName = getCanonicalAttrName(attr, product?.attributes);
    const rawName = typeof attr === 'string' ? attr : (attr.name || attr.slug || '');

    if (selections[canonicalName]) return selections[canonicalName];
    if (rawName && selections[rawName]) return selections[rawName];

    const normCanonical = normalizeAttrVal(canonicalName);
    const normRaw = normalizeAttrVal(rawName);
    for (const [k, val] of Object.entries(selections)) {
      const normK = normalizeAttrVal(k);
      if (normK === normCanonical || normK === normRaw || normK.replace(/^pa/, '') === normRaw.replace(/^pa/, '')) {
        return val;
      }
    }
    return undefined;
  }, [product]);

  // Check if a specific option is available given current selections of other attributes
  const isOptionAvailable = React.useCallback((attrName: string, optVal: any, currentSelections: Record<string, string>): boolean => {
    try {
      if (!variationsData || variationsData.length === 0) return true;
      const normOpt = normalizeAttrVal(optVal);

      return variationsData.some(v => {
        if (!v || !v.attributes || !Array.isArray(v.attributes)) return false;

        // Must match optVal for this attribute
        const thisAttrMatch = v.attributes.find(va => {
          if (!va) return false;
          const canonical = getCanonicalAttrName(va, product?.attributes);
          return normalizeAttrVal(canonical) === normalizeAttrVal(attrName) || normalizeAttrVal(va.name) === normalizeAttrVal(attrName);
        });

        if (thisAttrMatch && thisAttrMatch.option !== '' && normalizeAttrVal(thisAttrMatch.option) !== normOpt) {
          return false;
        }

        // Must also be compatible with all OTHER selected attributes
        for (const otherAttr of variationAttributes) {
          if (!otherAttr || !otherAttr.name) continue;
          if (normalizeAttrVal(otherAttr.name) === normalizeAttrVal(attrName)) continue;
          const selectedVal = findSelectedVal(otherAttr, currentSelections);
          if (!selectedVal) continue;

          const otherAttrMatch = v.attributes.find(va => {
            if (!va) return false;
            const canonical = getCanonicalAttrName(va, product?.attributes);
            return normalizeAttrVal(canonical) === normalizeAttrVal(otherAttr.name) || normalizeAttrVal(va.name) === normalizeAttrVal(otherAttr.name);
          });

          if (otherAttrMatch && otherAttrMatch.option !== '' && normalizeAttrVal(otherAttrMatch.option) !== normalizeAttrVal(selectedVal)) {
            return false;
          }
        }

        return true;
      });
    } catch (err) {
      console.warn("isOptionAvailable check failed:", err);
      return true;
    }
  }, [variationsData, product, variationAttributes, findSelectedVal]);

  // Handle selecting / deselecting an option
  const handleSelectOption = React.useCallback((attrName: string, rawOpt: any) => {
    try {
      const opt = getOptionLabel(rawOpt);
      const canonical = getCanonicalAttrName(attrName, product?.attributes);
      const currentVal = findSelectedVal(attrName, selectedVariations);

      // If clicking the currently selected option, deselect it
      if (currentVal && (currentVal === opt || normalizeAttrVal(currentVal) === normalizeAttrVal(opt))) {
        setSelectedVariations(prev => {
          const next = { ...prev };
          delete next[attrName];
          if (canonical) delete next[canonical];
          for (const k of Object.keys(next)) {
            if (normalizeAttrVal(k) === normalizeAttrVal(attrName) || (canonical && normalizeAttrVal(k) === normalizeAttrVal(canonical))) {
              delete next[k];
            }
          }
          return next;
        });
        return;
      }

      const isAvail = isOptionAvailable(attrName, opt, selectedVariations);
      if (isAvail) {
        setSelectedVariations(prev => {
          const next = { ...prev, [attrName]: opt };
          if (canonical && canonical !== attrName) {
            next[canonical] = opt;
          }
          return next;
        });
      } else {
        // Incompatible with some other current selection:
        // Keep only other selections compatible with opt, clear the conflicting ones
        const nextSelections: Record<string, string> = { [attrName]: opt };
        if (canonical && canonical !== attrName) {
          nextSelections[canonical] = opt;
        }
        for (const [otherName, otherVal] of Object.entries(selectedVariations)) {
          if (normalizeAttrVal(otherName) === normalizeAttrVal(attrName) || (canonical && normalizeAttrVal(otherName) === normalizeAttrVal(canonical))) continue;
          if (isOptionAvailable(otherName, otherVal, { [attrName]: opt })) {
            nextSelections[otherName] = otherVal;
          }
        }
        setSelectedVariations(nextSelections);
      }
    } catch (err) {
      console.error("Failed to select option:", err);
    }
  }, [selectedVariations, isOptionAvailable, product, findSelectedVal]);

  // Find current variation based on selected attributes
  const currentVariation = React.useMemo(() => {
    try {
      if (!variationsData || variationsData.length === 0 || !product || product.type !== 'variable') return null;

      // 1. Strict attribute matching with tolerant key lookup
      const strictMatch = variationsData.find(v => {
        if (!v || !v.attributes || !Array.isArray(v.attributes)) return false;
        return v.attributes.every(attr => {
          if (!attr || attr.option === "") return true; // Means Any option
          const selected = findSelectedVal(attr, selectedVariations);
          if (!selected) return false;
          return normalizeAttrVal(selected) === normalizeAttrVal(attr.option);
        });
      });

      if (strictMatch) return strictMatch;

      // 2. Loose fallback matching across option values
      const selectedVals = Object.values(selectedVariations).map(normalizeAttrVal).filter(Boolean);
      if (selectedVals.length > 0) {
        const looseMatch = variationsData.find(v => {
          if (!v || !v.attributes || !Array.isArray(v.attributes)) return false;
          return v.attributes.every(attr => {
            if (!attr || attr.option === "") return true;
            return selectedVals.includes(normalizeAttrVal(attr.option));
          });
        });
        if (looseMatch) return looseMatch;

        // 3. Match against variation name or description
        const nameMatch = variationsData.find(v => {
          if (!v) return false;
          const vName = normalizeAttrVal((v as any).name || '');
          const vDesc = normalizeAttrVal((v as any).description || '');
          return selectedVals.every(val => vName.includes(val) || vDesc.includes(val));
        });
        if (nameMatch) return nameMatch;
      }

      // 4. If there is only one variation available, use it
      if (variationsData.length === 1) {
        return variationsData[0];
      }

      return null;
    } catch (err) {
      console.error("Error evaluating current variation:", err);
      return null;
    }
  }, [variationsData, selectedVariations, product, variationAttributes, findSelectedVal]);

  const currentImageSrc = 
    currentVariation?.image?.src || 
    product?.images?.[selectedImageIndex]?.src || 
    product?.images?.[0]?.src || 
    '';
  const isImageLoading = currentImageSrc ? !loadedImages[currentImageSrc] : false;

  useEffect(() => {
    if (currentVariation?.image?.src && product?.images && Array.isArray(product.images)) {
      const idx = product.images.findIndex(img => 
        img && (img.src === currentVariation.image?.src || (img.id && img.id === currentVariation.image?.id))
      );
      if (idx !== -1) {
        setSelectedImageIndex(idx);
      }
    }
  }, [currentVariation]);

  const allAttributesSelected = React.useMemo(() => {
    if (product?.type !== 'variable') return true;
    if (variationAttributes.length === 0) return true;
    return variationAttributes.every(a => !!findSelectedVal(a, selectedVariations));
  }, [product, variationAttributes, selectedVariations, findSelectedVal]);

  const isInvalidCombination = React.useMemo(() => {
    if (product?.type !== 'variable') return false;
    if (!allAttributesSelected) return false;
    if (!variationsData || variationsData.length === 0) return false;
    return !currentVariation;
  }, [product, allAttributesSelected, variationsData, currentVariation]);

  const isOutOfStock = React.useMemo(() => {
    if (product?.type === 'variable') {
      if (currentVariation) {
        return currentVariation.stock_status === 'outofstock';
      }
      return false;
    }
    return product?.stock_status === 'outofstock';
  }, [product, currentVariation]);

  const currentPrice = currentVariation 
    ? (currentVariation.price || currentVariation.sale_price || currentVariation.regular_price)
    : product?.price;

  const isAddToCartDisabled = React.useMemo(() => {
    const priceNum = parseFloat(String(currentPrice || product?.price || "0").replace(/[^0-9.]/g, ""));
    if (product?.type === 'variable') {
      if (!allAttributesSelected) return true;
      if (isInvalidCombination || !currentVariation) return true;
      if (isOutOfStock) return true;
      if (isNaN(priceNum) || priceNum <= 0) return true;
      return false;
    }
    return isOutOfStock || isNaN(priceNum) || priceNum <= 0;
  }, [product, allAttributesSelected, isInvalidCombination, currentVariation, isOutOfStock, currentPrice]);

  const handleAddToCart = async () => {
    setSelectionError(null);
    if (!product) return;

    if (product.type === "variable") {
      if (!allAttributesSelected) {
        const missingAttributes = variationAttributes.filter(a => a && a.name && !findSelectedVal(a, selectedVariations));
        setSelectionError(`Please select: ${missingAttributes.map(a => a.name).join(", ")}`);
        try {
          if (addToCartRef.current) {
            addToCartRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        } catch {}
        return;
      }
      if (!currentVariation && variationsData.length > 0) {
        setSelectionError(t("product.combination_unavailable", "This combination is unavailable. Please choose another option."));
        return;
      }
    }

    const priceNum = parseFloat(String(currentPrice || product.price || "0").replace(/[^0-9.]/g, ""));
    if (priceNum <= 0) {
      setSelectionError("This product is currently unavailable for purchase (no price set).");
      return;
    }

    const finalVariationId = currentVariation?.id || (
      product.type === "variable" && variationsData.length === 1 ? variationsData[0].id : undefined
    );

    try {
      await wooApi.addToCart({ 
        ...product, 
        price: currentPrice || product.price,
        images: currentVariation?.image?.src 
          ? [{ id: currentVariation.image.id || 0, src: currentVariation.image.src, alt: currentVariation.image.alt || "" }] 
          : (product.images || [])
      }, quantity, selectedVariations, finalVariationId);

      setIsAdded(true);
      setShowSuccessToast(true);
      setTimeout(() => setIsAdded(false), 2500);
      setTimeout(() => setShowSuccessToast(false), 5000);

      if (typeof window !== "undefined" && (window as any).gtag) {
        try {
          (window as any).gtag("event", "add_to_cart", {
            currency: "USD",
            value: priceNum * quantity,
            items: [{
              item_id: String(product.id || ""),
              item_name: product.name || "",
              price: priceNum,
              quantity: quantity
            }]
          });
        } catch (gtagErr) {
          console.warn("Analytics event failed", gtagErr);
        }
      }
    } catch (err: any) {
      console.error("Error adding to cart:", err);
      setSelectionError(err.message || "Failed to add to cart. Please try again.");
    }
  };

  const getAddToCartText = () => {
    if (product?.type === 'variable') {
      if (!allAttributesSelected) {
        return t('product.select_options', 'Select Options');
      }
      if (isInvalidCombination || !currentVariation) {
        return t('product.unavailable', 'Unavailable');
      }
      if (isOutOfStock) {
        return t('cart.out_of_stock', 'Out of Stock');
      }
      return t('cart.add_to_cart', 'Add to Cart');
    }
    if (isOutOfStock) {
      return t('cart.out_of_stock', 'Out of Stock');
    }
    return t('cart.add_to_cart', 'Add to Cart');
  };

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8 md:py-12 animate-pulse">
        <div className="flex items-center gap-2 mb-8">
          <div className="h-4 bg-slate-200 rounded w-12"></div>
          <div className="h-4 w-4 bg-slate-200 rounded"></div>
          <div className="h-4 bg-slate-200 rounded w-20"></div>
          <div className="h-4 w-4 bg-slate-200 rounded"></div>
          <div className="h-4 bg-slate-200 rounded w-32"></div>
        </div>
        
        <div className="grid md:grid-cols-2 gap-12 bg-white p-6 md:p-10 rounded-2xl border border-slate-100 shadow-sm mb-12">
          {/* Skeleton Image Gallery */}
          <div className="flex flex-col gap-4 min-w-0">
            <div className="aspect-square w-full bg-slate-100 rounded-xl border border-slate-100"></div>
            <div className="flex gap-4">
              <div className="flex-shrink-0 w-20 h-20 rounded-lg bg-slate-100"></div>
              <div className="flex-shrink-0 w-20 h-20 rounded-lg bg-slate-100"></div>
              <div className="flex-shrink-0 w-20 h-20 rounded-lg bg-slate-100"></div>
            </div>
          </div>
          
          {/* Skeleton Info */}
          <div className="flex flex-col">
            <div className="h-3 bg-slate-200 rounded w-20 mb-2"></div>
            <div className="h-10 md:h-12 bg-slate-200 rounded w-3/4 mb-4"></div>
            
            <div className="flex items-center gap-4 mb-6">
              <div className="h-4 bg-slate-200 rounded w-32"></div>
            </div>
            
            <div className="flex items-center gap-4 mb-6 pb-6 border-b border-slate-100">
              <div className="h-8 bg-slate-200 rounded w-32"></div>
            </div>
            
            <div className="space-y-3 mb-8">
              <div className="h-4 bg-slate-200 rounded w-full"></div>
              <div className="h-4 bg-slate-200 rounded w-full"></div>
              <div className="h-4 bg-slate-200 rounded w-5/6"></div>
            </div>
            
            <div className="h-px bg-slate-100 w-full mb-8"></div>
            
            <div className="mb-8">
              <div className="h-4 bg-slate-200 rounded w-24 mb-4"></div>
              <div className="flex gap-4">
                 <div className="h-12 w-32 bg-slate-200 rounded-lg"></div>
                 <div className="h-12 w-full bg-slate-200 rounded-lg"></div>
              </div>
            </div>
            
            <div className="mt-8 bg-slate-50 p-6 rounded-xl border border-slate-100 space-y-4">
                <div className="h-4 bg-slate-200 rounded w-full"></div>
                <div className="h-4 bg-slate-200 rounded w-3/4"></div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-bold text-red-600 mb-4">Error Loading Product</h1>
        <p className="text-red-500 max-w-lg mx-auto">{error}</p>
        <Link to="/" className="inline-block mt-8 bg-brand-primary text-white font-bold py-2 px-6 rounded-lg">Return to {t('nav.home', 'Home')}</Link>
      </div>
    );
  }

  if (!product) {
    return <div className="min-h-screen flex items-center justify-center">Product not found.</div>;
  }

  return (
    <>
      <div className="container mx-auto px-4 py-8 md:py-12">
        <Seo 
          title={decodeHtmlEntities(product.name)}
          description={(product.short_description || product.description || '').replace(/<[^>]+>/g, '').slice(0, 160)}
          type="product"
          image={product.images?.[0]?.src || ''}
          jsonLd={{
            "@context": "https://schema.org/",
            "@type": "Product",
            "name": product.name,
            "image": (product.images || []).map(img => img?.src).filter(Boolean),
            "description": (product.short_description || product.description || '').replace(/<[^>]+>/g, '').slice(0, 300),
            "sku": product.id ? product.id.toString() : '',
            "offers": {
              "@type": "Offer",
              "url": typeof window !== 'undefined' ? window.location.href : '',
              "priceCurrency": "USD",
              "price": currentPrice || product.price || "0",
              "availability": isOutOfStock ? "https://schema.org/OutOfStock" : "https://schema.org/InStock"
            },
            "aggregateRating": {
              "@type": "AggregateRating",
              "ratingValue": product.average_rating || "5.0",
              "reviewCount": product.rating_count || 1
            }
          }}
        />

      <div className="mb-6 text-sm text-slate-500 font-medium">
        <Link to="/" className="hover:text-brand-primary">{t('nav.home', 'Home')}</Link>
        <span className="mx-2">/</span>
        {product.categories?.[0] ? (
          <Link to={`/category/${product.categories[0].slug}`} className="hover:text-brand-primary">
            {decodeHtmlEntities(product.categories[0].name)}
          </Link>
        ) : (
          <Link to="/shop" className="hover:text-brand-primary">{t('nav.shop', 'Shop')}</Link>
        )}
        <span className="mx-2">/</span>
        <span className="text-slate-900">{decodeHtmlEntities(product.name)}</span>
      </div>

      {/* Mobile Sticky Header for Image & Variation Name */}
      <div 
        className={`fixed top-[73px] left-0 right-0 z-[40] bg-white border-b border-slate-200 p-3 shadow-sm transition-transform duration-300 md:hidden flex items-start gap-4 ${showStickyHeader ? 'translate-y-0' : '-translate-y-[150%]'}`}
      >
        <div className="w-[40%] aspect-square max-w-[160px] bg-slate-50 border border-slate-100 rounded-lg flex-shrink-0 flex items-center justify-center overflow-hidden">
          <img 
            src={getOptimizedImageUrl(currentImageSrc, 160)} 
            alt="Current Variant" 
            className="w-full h-full object-contain"
            loading="lazy"
            decoding="async"
          />
        </div>
        <div className="flex flex-col min-w-0 flex-1 pt-1">
          <span className="text-sm font-bold text-slate-900 line-clamp-2">{decodeHtmlEntities(product.name)}</span>
          {isInvalidCombination ? (
             <span className="text-xs text-red-500 font-bold mt-1 truncate">
                 {t('product.unavailable', 'Unavailable')}
             </span>
          ) : currentVariation ? (
             <span className="text-sm text-brand-primary font-bold mt-1 truncate">
                 {Array.isArray(currentVariation?.attributes) ? currentVariation.attributes.filter(a => a?.option).map(a => getOptionLabel(a.option)).join(', ') : ''}
             </span>
          ) : (
             <span className="text-sm text-slate-500 mt-1 truncate">
                 {Object.values(selectedVariations).filter(Boolean).map(getOptionLabel).join(', ') || t('product.select_options', 'Select options')}
             </span>
          )}
          <div className="font-bold text-slate-900 mt-1">
            {isInvalidCombination ? (
              <span key="sticky-invalid" className="text-sm text-slate-400 font-bold">{t('product.unavailable', 'Unavailable')}</span>
            ) : currentVariation ? (
              <div key={`sticky-var-${currentVariation.id}`} className="flex items-baseline gap-2">
                <span className="text-lg">${currentVariation.price}</span>
                {currentVariation.regular_price && currentVariation.regular_price !== currentVariation.price && (
                  <span className="text-xs text-slate-400 line-through font-bold">${currentVariation.regular_price}</span>
                )}
              </div>
            ) : typeof product.price_html === 'string' ? (
              <div 
                key="sticky-html"
                className="woo-price text-lg"
                dangerouslySetInnerHTML={{ __html: product.price_html.replace(/Price range/gi, '').replace(/가격 범위/g, '').replace(/范[围|圍][^<]*/g, '').replace(/价格[^<]*/g, '') }} 
              />
            ) : (
              <div key="sticky-default" className="flex items-baseline gap-2">
                <span className="text-lg">${product.price}</span>
                {product.regular_price !== product.price && (
                  <span className="text-xs text-slate-400 line-through font-bold">${product.regular_price}</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-12 bg-white p-6 md:p-10 rounded-2xl border border-slate-100 shadow-sm mb-12">
        {/* Product Image Gallery */}
        <div ref={imageGalleryRef} className="flex flex-col gap-4 min-w-0">
          <div className="aspect-square w-full bg-slate-50 rounded-xl border border-slate-100 overflow-hidden relative flex items-center justify-center p-4 md:p-8">
            {isImageLoading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-50/50 backdrop-blur-sm">
                <div className="w-10 h-10 border-4 border-slate-200 border-t-brand-primary rounded-full animate-spin"></div>
              </div>
            )}
            <img 
              key={currentImageSrc}
              ref={imgRef}
              src={getOptimizedImageUrl(currentImageSrc, 800)} 
              alt={(product.images || [])[selectedImageIndex]?.alt || decodeHtmlEntities(product.name)} 
              className={`max-w-full max-h-full object-contain transition-opacity duration-300 ${isImageLoading ? 'opacity-0' : 'opacity-100'}`}
              referrerPolicy="no-referrer"
              fetchPriority="high"
              decoding="async"
              onLoad={() => {
                if (currentImageSrc) setLoadedImages(prev => ({ ...prev, [currentImageSrc]: true }));
              }}
              onError={() => {
                if (currentImageSrc) setLoadedImages(prev => ({ ...prev, [currentImageSrc]: true }));
              }}
            />
          </div>

          {(product.images || []).length > 1 && (
            <div className="flex gap-4 overflow-x-auto pb-2 scrollbar-hide">
              {(product.images || []).map((image, idx) => (
                <button
                  key={image?.id || idx}
                  onClick={() => setSelectedImageIndex(idx)}
                  className={`flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden border-2 transition-all ${selectedImageIndex === idx ? 'border-brand-primary' : 'border-transparent hover:border-slate-300'}`}
                >
                  <img
                    src={getOptimizedImageUrl(image?.src, 120)}
                    alt={image?.alt || `${decodeHtmlEntities(product.name)} - Image ${idx + 1}`}
                    className="w-full h-full object-cover"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Product Info */}
        <div className="flex flex-col min-w-0">
          {product.categories?.[0]?.name && (
            <span className="text-xs font-bold text-brand-primary uppercase tracking-widest mb-2">
              {decodeHtmlEntities(product.categories[0].name)}
            </span>
          )}
          <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-4 leading-tight">
            {decodeHtmlEntities(product.name)}
          </h1>

          <div className="flex items-center gap-4 mb-6">
             <div className="flex items-center gap-1">
                <div className="flex text-yellow-400">
                  <Star size={16} fill="currentColor" stroke="none" />
                  <Star size={16} fill="currentColor" stroke="none" />
                  <Star size={16} fill="currentColor" stroke="none" />
                  <Star size={16} fill="currentColor" stroke="none" />
                  <Star size={16} fill="currentColor" stroke="none" />
                </div>
                <span className="font-bold text-slate-900 ml-1">{product.average_rating}</span>
             </div>
             <span className="text-slate-300">|</span>
             <a href="#reviews" onClick={(e) => { e.preventDefault(); setActiveTab('reviews'); document.getElementById('details-section')?.scrollIntoView({ behavior: 'smooth' }); }} className="text-sm font-medium text-brand-primary hover:underline">
               {product.rating_count} {t('product.reviews', 'Reviews')}
             </a>
          </div>

          <div className="mb-8 font-black text-slate-900 flex items-center">
            {isInvalidCombination ? (
              <div key="price-invalid" className="flex flex-col">
                <span className="text-3xl text-slate-400 font-bold">{t('product.unavailable', 'Unavailable')}</span>
                <span className="text-sm text-amber-600 font-medium mt-1.5 flex items-center gap-1.5 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200">
                  <svg className="w-4 h-4 shrink-0 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <span>{t('product.combination_unavailable', 'This combination is unavailable. Please choose another option.')}</span>
                </span>
              </div>
            ) : currentVariation ? (
              <div key={`price-var-${currentVariation.id}`} className="flex items-baseline">
                <span className="text-4xl">${currentVariation.price}</span>
                {currentVariation.regular_price && currentVariation.regular_price !== currentVariation.price && (
                  <span className="text-lg text-slate-400 line-through font-bold ml-3">${currentVariation.regular_price}</span>
                )}
              </div>
            ) : typeof product.price_html === 'string' ? (
              <div 
                key="price-html"
                className="woo-price text-4xl"
                dangerouslySetInnerHTML={{ __html: product.price_html.replace(/Price range/gi, '').replace(/가격 범위/g, '').replace(/范[围|圍][^<]*/g, '').replace(/价格[^<]*/g, '') }} 
              />
            ) : (
              <div key="price-default" className="flex items-baseline">
                <span className="text-4xl">${product.price}</span>
                {product.regular_price !== product.price && (
                  <span className="text-lg text-slate-400 line-through font-bold ml-3">${product.regular_price}</span>
                )}
              </div>
            )}
          </div>

          <div 
            className="prose prose-sm text-slate-600 mb-6 max-w-full break-words overflow-x-auto"
            dangerouslySetInnerHTML={{ __html: getSafeHtml(product.short_description) }} 
          />

          {/* Product Attributes / Variations */}
          <div ref={addToCartRef} className="scroll-mt-32">
            {product.type === 'variable' && variationAttributes.length > 0 && (
              <div className="mb-6 space-y-5">
                <div className="flex items-center justify-between pb-1">
                  <span className="text-xs uppercase tracking-wider font-bold text-slate-400">Specifications</span>
                  {Object.keys(selectedVariations).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedVariations({})}
                      className="text-xs font-semibold text-brand-primary hover:underline cursor-pointer"
                    >
                      {t('product.clear_all', 'Clear all')}
                    </button>
                  )}
                </div>
                {variationAttributes.map(attr => (
                  <div key={attr.id || attr.name} className="flex flex-col">
                    <div className="flex items-center justify-between mb-2">
                      {(() => {
                        const selVal = findSelectedVal(attr, selectedVariations);
                        return (
                          <>
                            <label className="text-sm font-semibold text-slate-900">
                              <span>{attr.name}:</span>{' '}
                              {selVal ? (
                                <span key="sel-val" className="font-normal text-slate-600 ml-1">{getOptionLabel(selVal)}</span>
                              ) : (
                                <span key="sel-placeholder" className="text-xs font-normal text-amber-600 ml-1">({t('product.select_options', 'Select Options')})</span>
                              )}
                            </label>
                            {selVal && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedVariations(prev => {
                                    const next = { ...prev };
                                    delete next[attr.name];
                                    const canonical = getCanonicalAttrName(attr, product?.attributes);
                                    if (canonical) delete next[canonical];
                                    return next;
                                  });
                                }}
                                className="text-xs text-slate-400 hover:text-brand-primary cursor-pointer"
                              >
                                {t('product.clear_selection', 'Clear')}
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap gap-2">
                       {(Array.isArray(attr.options) ? attr.options : []).map((rawOpt: any, optIdx: number) => {
                         const opt = getOptionLabel(rawOpt);
                         const selVal = findSelectedVal(attr, selectedVariations);
                         const isSelected = selVal === opt || normalizeAttrVal(selVal) === normalizeAttrVal(opt);
                         const isAvailable = isOptionAvailable(attr.name, opt, selectedVariations);
                         return (
                           <button
                             key={`${opt}_${optIdx}`}
                             type="button"
                             onClick={() => handleSelectOption(attr.name, opt)}
                             title={!isAvailable ? 'Unavailable with current selection' : undefined}
                             className={`px-4 py-2 border rounded-lg text-sm font-medium transition-all relative cursor-pointer ${
                               isSelected 
                                 ? 'border-brand-primary bg-brand-primary/10 text-brand-primary font-bold shadow-sm ring-1 ring-brand-primary' 
                                 : isAvailable
                                   ? 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                   : 'border-slate-200/60 bg-slate-50 text-slate-400 opacity-60 hover:opacity-100 hover:border-slate-300 line-through'
                             }`}
                           >
                             {opt}
                           </button>
                         );
                       })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-4 mt-auto border-t border-slate-100 pt-8">
              <div className="flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden w-32">
                <button onClick={() => setQuantity(Math.max(1, quantity - 1))} className="px-4 py-3 text-slate-500 hover:bg-slate-50 transition-colors font-bold cursor-pointer">-</button>
                <input type="number" min="1" value={quantity} onChange={e => setQuantity(parseInt(e.target.value) || 1)} className="w-full text-center font-bold text-slate-900 outline-none" />
                <button onClick={() => setQuantity(quantity + 1)} className="px-4 py-3 text-slate-500 hover:bg-slate-50 transition-colors font-bold cursor-pointer">+</button>
              </div>
              {selectionError && (
                <div className="w-full p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-sm font-medium mb-3 flex items-center justify-between">
                  <span>{selectionError}</span>
                  <button type="button" onClick={() => setSelectionError(null)} className="text-red-400 hover:text-red-700 ml-2 font-bold">×</button>
                </div>
              )}
              <button 
                id="add-btn"
                type="button"
                disabled={isAddToCartDisabled}
                onClick={handleAddToCart}
                className={`flex-grow font-bold text-lg rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 py-4 cursor-pointer ${
                  isAddToCartDisabled
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed border border-slate-300/50 shadow-none'
                    : isAdded
                      ? 'bg-emerald-600 text-white shadow-[0_4px_14px_0_rgba(16,185,129,0.39)]'
                      : 'bg-brand-primary text-white shadow-[0_4px_14px_0_rgba(37,99,235,0.39)] hover:shadow-[0_6px_20px_rgba(37,99,235,0.23)] hover:-translate-y-0.5'
                }`}
              >
                {isAdded ? (
                  <span key="btn-added" className="inline-flex items-center gap-2">
                    <Check size={20} className="stroke-[3]" />
                    <span>{t('cart.added', 'Added to Cart')}</span>
                  </span>
                ) : (
                  <span key="btn-default" className="inline-flex items-center gap-2">
                    <ShoppingCart size={20} />
                    <span>{getAddToCartText()}</span>
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-4 text-sm text-slate-600 font-medium">
             <div className="flex gap-2 items-start">
               <Truck className="text-brand-primary shrink-0" size={20} />
               <span>Free next-day delivery for Professional members</span>
             </div>
             <div className="flex gap-2 items-start">
               <ShieldCheck className="text-brand-primary shrink-0" size={20} />
               <span>2-Year Manufacturer Warranty included</span>
             </div>
          </div>
        </div>
      </div>

      {/* Product Full Details Section */}
      <div id="details-section" className="bg-white p-6 md:p-10 rounded-2xl border border-slate-100 shadow-sm scroll-mt-24">
        <div className="flex flex-wrap gap-8 border-b border-slate-200 mb-8">
          <button
            onClick={() => setActiveTab('description')}
            className={`pb-4 text-lg font-bold transition-colors relative ${activeTab === 'description' ? 'text-brand-primary' : 'text-slate-500 hover:text-slate-900'}`}
          >
            {t('product.details', 'Product Details')}
            {activeTab === 'description' && (
              <span className="absolute bottom-0 left-0 w-full h-0.5 bg-brand-primary rounded-t-full" />
            )}
          </button>
          <button
            onClick={() => setActiveTab('reviews')}
            className={`pb-4 text-lg font-bold transition-colors relative ${activeTab === 'reviews' ? 'text-brand-primary' : 'text-slate-500 hover:text-slate-900'}`}
          >
            {t('product.reviews', 'Reviews')} ({product.rating_count})
            {activeTab === 'reviews' && (
              <span className="absolute bottom-0 left-0 w-full h-0.5 bg-brand-primary rounded-t-full" />
            )}
          </button>
        </div>

        {activeTab === 'description' && (
          <div 
            className="prose prose-slate max-w-none px-2 break-words overflow-x-auto"
            dangerouslySetInnerHTML={{ __html: getSafeHtml(product.description) }} 
          />
        )}

        {activeTab === 'reviews' && (
          <ProductReviews productId={product.id} initialCount={product.rating_count} averageRating={product.average_rating} />
        )}
      </div>

      <div 
        className={`fixed bottom-[56px] left-0 right-0 z-[40] bg-white border-t border-slate-200 p-4 shadow-[0_-4px_10px_rgba(0,0,0,0.05)] transition-transform duration-300 md:hidden flex justify-center ${showStickyAdd ? 'translate-y-0' : 'translate-y-[150%]'}`}
      >
        <div className="flex items-center justify-between gap-4 w-full max-w-7xl">
          <div className="flex flex-col min-w-0">
            <span className="text-xs text-slate-500 font-medium truncate">{decodeHtmlEntities(product.name)}</span>
            <span className="text-lg font-bold text-slate-900">
              {isInvalidCombination ? (
                <span key="bottom-invalid" className="text-sm text-slate-400 font-medium">{t('product.unavailable', 'Unavailable')}</span>
              ) : (
                <span key="bottom-price">{`$${currentPrice || ''}`}</span>
              )}
            </span>
          </div>
          <button 
            type="button"
            disabled={isAddToCartDisabled}
            onClick={() => {
              try {
                if (allAttributesSelected) {
                  handleAddToCart();
                } else {
                  const missing = variationAttributes.filter(a => a && a.name && !findSelectedVal(a, selectedVariations));
                  setSelectionError(`Please select: ${missing.map(a => a.name).join(", ")}`);
                  try {
                    if (addToCartRef.current) {
                      addToCartRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
                    }
                  } catch {}
                }
              } catch (btnErr) {
                console.error("Add to cart button click error:", btnErr);
              }
            }}
            className={`font-bold px-6 py-3 rounded-lg shadow-sm whitespace-nowrap cursor-pointer transition-colors ${
              isAddToCartDisabled
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                : isAdded
                  ? 'bg-emerald-600 text-white'
                  : 'bg-brand-primary text-white'
            }`}
          >
            {isAdded ? (
              <span key="sticky-btn-added">{t('cart.added', 'Added to Cart')}</span>
            ) : (
              <span key="sticky-btn-default">{getAddToCartText()}</span>
            )}
          </button>
        </div>
      </div>
      {showSuccessToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white px-5 py-3.5 rounded-xl shadow-2xl flex items-center gap-4 text-sm font-semibold max-w-md w-[92%] border border-emerald-500">
          <Check size={20} className="shrink-0 text-white stroke-[3]" />
          <span className="flex-1 truncate">{t("cart.added", "Added to Cart")}!</span>
          <Link to="/cart" className="bg-white text-emerald-800 px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-emerald-50 transition-colors shrink-0">
            {t("cart.view_cart", "View Cart")}
          </Link>
          <Link to="/checkout" className="bg-emerald-950 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-emerald-900 transition-colors shrink-0">
            {t("cart.checkout", "Checkout")}
          </Link>
          <button type="button" onClick={() => setShowSuccessToast(false)} className="text-emerald-200 hover:text-white p-1">✕</button>
        </div>
      )}
    </div>
    <WhatsAppAgents />
    </>
  );
};
