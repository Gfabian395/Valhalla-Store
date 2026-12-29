import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const CartContext = createContext();
const CLAVE_CARRITO_LOCAL = 'valhalla_carrito';

export const useCart = () => useContext(CartContext);

const obtenerPrecioUnitario = (item) => {
  const raw =
    item?.precioOferta !== undefined && item?.precioOferta !== null
      ? item.precioOferta
      : item?.precio;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 0;
};

export const CartProvider = ({ children }) => {
  const [cart, setCart] = useState(() => {
    try {
      const guardado = localStorage.getItem(CLAVE_CARRITO_LOCAL);
      return guardado ? JSON.parse(guardado) : [];
    } catch {
      return [];
    }
  });

  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_CARRITO_LOCAL, JSON.stringify(cart));
    } catch (error) {
      console.error('Error al guardar el carrito en localStorage:', error);
    }
  }, [cart]);

  const openCart = useCallback(() => {
    setIsCartOpen(true);
  }, []);

  const closeCart = useCallback(() => {
    setIsCartOpen(false);
  }, []);

  const toggleCart = useCallback(() => {
    setIsCartOpen((prev) => !prev);
  }, []);

  const addToCart = (product) => {
    if (!product?.id) return;

    setCart((prevCart) => {
      const varianteActiva = product.variante || product.talle || null;
      const itemId =
        product.cartItemId ||
        (varianteActiva ? `${product.id}-${varianteActiva}` : product.id);

      const precioUnitario = obtenerPrecioUnitario(product);
      const stockMax =
        product.stockMaximo !== undefined && product.stockMaximo !== null
          ? Math.max(0, Number(product.stockMaximo) || 0)
          : null;

      const existingItem = prevCart.find(
        (item) => (item.cartItemId || item.id) === itemId
      );

      if (existingItem) {
        const limite =
          stockMax !== null
            ? stockMax
            : existingItem.stockMaximo !== undefined && existingItem.stockMaximo !== null
              ? Math.max(0, Number(existingItem.stockMaximo) || 0)
              : null;

        if (limite !== null && existingItem.quantity >= limite) {
          return prevCart;
        }

        return prevCart.map((item) =>
          (item.cartItemId || item.id) === itemId
            ? {
                ...item,
                precio: precioUnitario,
                precioOferta: precioUnitario,
                categoriaId: product.categoriaId ?? item.categoriaId ?? null,
                variante: varianteActiva ?? item.variante ?? null,
                talle: varianteActiva ?? item.talle ?? null,
                stockMaximo: limite,
                quantity: item.quantity + 1
              }
            : item
        );
      }

      if (stockMax !== null && stockMax <= 0) {
        return prevCart;
      }

      return [
        ...prevCart,
        {
          ...product,
          cartItemId: itemId,
          categoriaId: product.categoriaId ?? null,
          variante: varianteActiva,
          talle: varianteActiva,
          precio: precioUnitario,
          precioOferta: precioUnitario,
          stockMaximo: stockMax,
          quantity: 1
        }
      ];
    });
  };

  const removeFromCart = (targetId) => {
    setCart((prevCart) =>
      prevCart.filter((item) => (item.cartItemId || item.id) !== targetId)
    );
  };

  const updateQuantity = (targetId, delta) => {
    setCart((prevCart) =>
      prevCart
        .map((item) => {
          const itemId = item.cartItemId || item.id;
          if (itemId !== targetId) return item;

          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;

          const limite =
            item.stockMaximo !== undefined && item.stockMaximo !== null
              ? Math.max(0, Number(item.stockMaximo) || 0)
              : null;

          if (delta > 0 && limite !== null && newQty > limite) {
            return item;
          }

          return { ...item, quantity: newQty };
        })
        .filter(Boolean)
    );
  };

  const clearCart = () => {
    setCart([]);
    setIsCartOpen(false);
    try {
      localStorage.removeItem(CLAVE_CARRITO_LOCAL);
    } catch {
      // Ignorar errores de almacenamiento
    }
  };

  const totalItems = cart.reduce((acc, item) => acc + (Number(item.quantity) || 0), 0);

  const totalPrice = cart.reduce((acc, item) => {
    const precioUnitario = obtenerPrecioUnitario(item);
    return acc + precioUnitario * (Number(item.quantity) || 0);
  }, 0);

  return (
    <CartContext.Provider
      value={{
        cart,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        totalItems,
        totalPrice,
        isCartOpen,
        setIsCartOpen,
        openCart,
        closeCart,
        toggleCart
      }}
    >
      {children}
    </CartContext.Provider>
  );
};
