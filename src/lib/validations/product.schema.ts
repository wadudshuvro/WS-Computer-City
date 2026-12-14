import { z } from 'zod';
import { StockStatus } from '@prisma/client';

/** Accept absolute http(s) URLs or site-relative paths used by CMS uploads. */
const imageUrlSchema = z
  .string()
  .min(1, 'Image URL is required')
  .refine(
    (value) =>
      /^https?:\/\//i.test(value) || value.startsWith('/uploads/') || value.startsWith('/images/'),
    { message: 'Invalid image URL' }
  );

// Product Image Schema
export const productImageSchema = z.object({
  url: imageUrlSchema,
  alt: z.string().optional(),
  order: z.number().int().min(0).default(0),
  isPrimary: z.boolean().default(false),
});

// Product Specification Schema - supports both database specs (with CUID) and category specs (with key)
export const productSpecificationSchema = z.union([
  // Database specification (with CUID)
  z.object({
    specificationDefinitionId: z.string().min(1, 'Invalid specification definition ID'),
    value: z.string().min(1, 'Specification value is required'),
  }),
  // Category-based specification (with key)
  z.object({
    key: z.string().min(1, 'Specification key is required'),
    value: z.string().min(1, 'Specification value is required'),
  }),
]);

// Create Product Schema
const baseProductSchema = z.object({
  name: z.string().min(3, 'Product name must be at least 3 characters').max(255),
  slug: z
    .string()
    .min(3)
    .max(255)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase with hyphens'),
  sku: z
    .string()
    .min(3, 'SKU must be at least 3 characters')
    .max(100)
    .transform((val) => val.trim().toUpperCase())
    .refine((val) => /^[A-Z0-9-]+$/.test(val), {
      message: 'SKU must be alphanumeric with hyphens',
    }),
  description: z.string().optional().nullable(),
  shortDescription: z.string().max(2000).optional().nullable(),

  // Pricing
  price: z.number().positive('Price must be positive'),
  compareAtPrice: z.number().positive().optional().nullable(),
  costPrice: z.number().positive().optional().nullable(),

  // Stock
  stockStatus: z.nativeEnum(StockStatus),
  stockQuantity: z.number().int().min(0, 'Stock quantity cannot be negative').default(0),
  lowStockAlert: z.number().int().min(0).default(5),

  // Relations
  categoryId: z.string().min(1, 'Invalid category ID'),
  brandId: z.string().min(1, 'Invalid brand ID'),

  // SEO
  metaTitle: z.string().max(120).optional().nullable(),
  metaDescription: z.string().max(320).optional().nullable(),
  metaKeywords: z.string().optional().nullable(),
  gtin: z.string().max(14).optional().nullable(),
  mpn: z.string().max(80).optional().nullable(),

  // Features
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),

  sourceUrl: z
    .string()
    .trim()
    .url('Source URL must be a full https URL')
    .optional()
    .nullable()
    .or(z.literal('')),
  priceRule: z.enum(['MATCH', 'PLUS_FIXED', 'MINUS_FIXED', 'MINUS_PERCENT']).optional(),
  priceRuleValue: z.number().nonnegative().optional().nullable(),

  // Nested
  images: z.array(productImageSchema).min(1, 'At least one image is required'),
  specifications: z.array(productSpecificationSchema).optional(),
});

export const createProductSchema = baseProductSchema.refine(
  (data) => {
    // If compareAtPrice is provided, it must be greater than price
    if (data.compareAtPrice && data.compareAtPrice <= data.price) {
      return false;
    }
    return true;
  },
  {
    message: 'Compare at price must be greater than selling price',
    path: ['compareAtPrice'],
  }
);

// Update Product Schema (all fields optional)
export const updateProductSchema = baseProductSchema.partial().refine(
  (data) => {
    if (
      data.compareAtPrice != null &&
      data.price != null &&
      data.compareAtPrice <= data.price
    ) {
      return false;
    }
    return true;
  },
  {
    message: 'Compare at price must be greater than selling price',
    path: ['compareAtPrice'],
  }
);

// Product Filter Schema
export const productFilterSchema = z.object({
  category: z.string().optional(),
  brand: z.array(z.string()).or(z.string()).optional(),
  minPrice: z.number().positive().optional(),
  maxPrice: z.number().positive().optional(),
  stockStatus: z.array(z.nativeEnum(StockStatus)).or(z.nativeEnum(StockStatus)).optional(),
  search: z.string().max(80).optional(),
  sort: z
    .enum(['default', 'price_asc', 'price_desc', 'newest', 'updated', 'name'])
    .default('default'),
  page: z.number().int().positive().default(1),
  limit: z.number().int().min(1).max(48).default(20),
  specs: z.record(z.string()).optional(), // Dynamic specification filters
});

/** CMS lists need a larger page than the storefront. */
export const adminProductFilterSchema = productFilterSchema.extend({
  limit: z.number().int().min(1).max(100).default(20),
});

// Type exports
export type CreateProductDTO = z.infer<typeof createProductSchema>;
export type UpdateProductDTO = z.infer<typeof updateProductSchema>;
export type ProductFilterDTO = z.infer<typeof productFilterSchema>;
export type ProductImageDTO = z.infer<typeof productImageSchema>;
export type ProductSpecificationDTO = z.infer<typeof productSpecificationSchema>;
