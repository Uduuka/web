"use server";
import { AuthError } from "@supabase/supabase-js";
import env from "./env";
import axios from "axios";
import { createClient } from "./supabase/server";
import {  Currency, FlashPricing, Order, Pricing, Profile, StoreOrder } from "./types";
import { cookies } from "next/headers";

export const signup = async({email, password, profile} : {email: string, password: string, profile?: object}) => {
   return (await createClient()).auth.signUp({email, password, options: {data: profile ?? {}}})
}

export const signin = async({email, password} : {email: string, password: string}) => {
   return (await createClient()).auth.signInWithPassword({email, password})
}

export const resendVerificarionEmail = async(email: string) => {
   return await (await createClient()).auth.resend({
      type: "signup",
      email,
   })
}

export const  sendPasswordResetEmail = async(email: string) => {
   return ( await createClient()).auth.resetPasswordForEmail(
      email,
      {
         redirectTo: "http://localhost:3000/reset-password", // Optional: URL to redirect after clicking the reset link
      }
   );
}

export const updateUserPassword = async(newPassword: string) => {
   return (await createClient()).auth.updateUser({
      password: newPassword,
    });
}

export const getUser = async() =>{
   return (await createClient()).auth.getUser()
}

export const createOrUpdateProfile = async(data: Profile) => {
   return (await createClient()).from("profiles").upsert(data).select().single()
}

export const getProfile = async(uid?: string) => {
   let userID = uid
   const {data: {user}} = await getUser()
   if(!userID){
      userID = user?.id
      
   }

   if(!userID){
      return {
         error: {message: "Missing user gredentials"} as AuthError,
         data: null
      }
   }
   
   const {data, error} =  await (await createClient()).from('profiles').select("*, subscription:subscriptions(*)").eq('user_id', userID)

   if(data && data.length === 1){
      if(uid){
         return {data: {...data[0]} as Profile, error: null}

      }else{
         return {data: {...data[0], email: user?.email, phone: user?.phone, avatar_url: data[0].avatar_url ?? user?.user_metadata.avatar_url} as Profile, error: null}
         
      }
   }

   return {error, data: null}
   
}

export const signout = async() => {
   // Only this browser. The default scope is global, which would also sign the account out of
   // DolineMarket, Doline Store and Doline Rider on every phone.
   return (await createClient()).auth.signOut({ scope: "local" })
}

export const fetchCategories = async(filters?: {catSlug?: string, subCateSlug?: string}) => {
   if(filters?.subCateSlug){
      return (await createClient()).from('sub_categories').select("name, slug, category:categories(name,slug)").eq('slug', filters.subCateSlug)
   }
   if(filters?.catSlug){
      return (await createClient()).from('categories').select("name,slug, sub_categories(name, slug)").eq("slug", filters.catSlug)
   }
   return (await createClient()).from('categories').select("*, sub_categories(*)")
}

export const fetchAds = async(filters: {search?: string, storeID?: string, category?: string, subCategory?: string}) => {
   const supabase = createClient()
   const cookieStore = await cookies()
   const {lat, lon} = cookieStore.get('location') ? JSON.parse(cookieStore.get('location')?.value ?? '') : {}
   const currency = cookieStore.get('currency')?.value ?? 'UGX'
   let query
   let embedding

   if(filters.search){
      embedding = await getEmbedding(filters.search)
   }

   query = (await supabase).rpc('fetch_ads_by_currency', 
      {
         desired_currency: currency, 
         lat: lat ?? null, 
         lon: lon ?? null, 
         q_embedding: embedding?.[0] ?? null
      })

   // Filter by store id
   if(filters.storeID){
      query = query.eq('store_id', filters.storeID)
   }
   
   // Filter by category slug
   if(filters.category){
      query = query.eq('category_id', filters.category)
   }

   // Filter by sub_category slug
   if(filters.subCategory){
      query = query.eq('sub_category_id', filters.subCategory)
   }

   return await query
}

export const fetchPersonalAds = async({store_id}: any)=>{
   const supabase = await createClient();
   const {data} = await supabase.auth.getUser();

   let query = supabase.from("ads_list_view").select("*, images:ad_images(url)").eq("seller_id", data.user?.id)

   if(store_id){
      query = query.eq('store_id', store_id)
   }else if(store_id === null){
      query = query.is("store_id", null)
   }

   return await query;
}

export const fetchAd = async(id: string) => {
   return(await createClient())
      .from("ads_list_view")
      .select("*, seller:profiles(*), images:ad_images(*,deleted_at), store:stores(*)")
      .eq('id', id)
      .is('images.deleted_at', null)
      // .is('pricings.deleted_at', null)
      .single()
}

export const fetchFlashsales = async(search?: string) => {
   const supabase = createClient()
   const cookieStore = await cookies()
   const currency = cookieStore.get('currency')?.value ?? 'UGX'
   const location = cookieStore.get('location') ? JSON.parse(cookieStore.get('location')?.value ?? '') : {}
   const lat = location.lat ?? null
   const lon = location.lon ?? null
   let embedding = null;

   if(search){
      embedding = await getEmbedding(search)
   }

//    desired_currency text,
//   lat double precision DEFAULT NULL::double precision,
//   lon double precision DEFAULT NULL::double precision,
//   q_embedding vector DEFAULT NULL::vector,
//   flash boolean DEFAULT false
   return (await supabase).rpc("fetch_flash_ads_by_currency", {lat, lon, desired_currency: currency, q_embedding: embedding, flash: true})
}

export const fetchAdsInView = async(filters: any) => {
   const supabase = createClient()
   const {bounds} = filters

   let query
   query = (await supabase).rpc('fetch_ads_in_view', bounds)

   // Filter by search
   if(filters){
      if(filters.search){
         query = query.or(`title.ilike.%${filters.search}%, description.ilike.%${filters.search}%, category_id.ilike.%${filters.search}%, sub_category_id.ilike.%${filters.search}%`)
      }
   }

   // Filter by category slug
   if(filters.category){
      query = query.eq('category_id', filters.category)
   }

   // Filter by sub_category slug
   if(filters.subCategory){
      query = query.eq('sub_category_id', filters.subCategory)
   }
   return await query
}

export const sendMessage = async(message: {text: string, sender_id: string, receiver_id: string}) => {
   return (await createClient()).from("chat_messages").insert(message).select()
}

export const fetchMessages = async (you_id?: string) => {
   let query = (await createClient()).from('chat_messages').select()
   if(you_id){
      query = query.or(`sender_id.eq.${you_id},receiver_id.eq.${you_id}`)
   }
   return query
}

export const fetchThreads = async () => {
   return (await createClient()).from('threads').select('*')
}

export const postAd = async(ad: any) => {
   return (await createClient()).from("ads").insert(ad).select("id").single()
}

export const postPricing = async(pricings: Pricing<any>[]) => {
   return (await createClient()).from("pricings").insert(pricings).select()
}

export const deletePricing = async(pricing_id: string) => {
   return (await createClient()).from('pricings').update({deleted_at: new Date()}).eq('id', pricing_id)
}

export const uploadFiles = async(files: File[], backetName: string, folderName: string) => {
   const supabase = await createClient()
   const base_url = process.env.NEXT_PUBLIC_SUPABASE_URL
  
      const uploadPromises = Array.from(files).map(async(file) => {
         const filePath = `${folderName}/${file.name}`
         const {data, error} = await supabase.storage.from(backetName).upload(filePath, file,{
            cacheControl: '3600',
            upsert: true
         })

         if(error){
            return {error: `${file.name} failed to upload, ${error.message}`}
         }
         // https://mqistandrulavcbncpwn.supabase.co/storage/v1/object/public/ads/30/online-is-beter.avif
         // http://127.0.0.1:54321/storage/v1/object/public/ads/114/logo-colored.png

         return {url: `${base_url}/storage/v1/object/public/${data.fullPath}`}

      })

      return await Promise.all(uploadPromises)
   
}

// Batch upload helper with progress tracking
type UploadObject = {
   bucketName: string,
   folderPath: string,
   files: File[],
   batchSize: number
}
export const batchUploadFiles = async ({
   bucketName,
   folderPath,
   files,
   batchSize = 3, // Number of concurrent uploads
 }: UploadObject) => {
   // Total files to upload
   const totalFiles = files.length
   let uploadedFiles = 0
   let failedFiles = 0
   const results = []
   const supabase = await createClient()
   
   // Process files in batches
   for (let i = 0; i < totalFiles; i += batchSize) {
     const batch = Array.from(files).slice(i, i + batchSize)
     
     // Create upload promises for this batch
     const batchPromises = batch.map(async file => {
       const filePath = `${folderPath}/${file.name}`
       const result = await supabase
           .storage
           .from(bucketName)
           .upload(filePath, file, {
              cacheControl: '3600',
              upsert: false
           });
        // Track progress
        if (result.error) {
           failedFiles += 1;
         }else{
            uploadedFiles += 1;
        }
        return {
           fileName: file.name,
           fileUrl: result.data?.fullPath ? env.storageUrl + result.data.fullPath : undefined,
           ...result
        };
     })
     
     // Wait for this batch to complete before starting the next
     const batchResults = await Promise.all(batchPromises)
     results.push(...batchResults)
   }
   
   return {
     success: failedFiles === 0,
     totalFiles,
     uploadedFiles,
     failedFiles,
     results
   }
}

export const createAdImages = async(images: {url: string, ad_id: string, is_default: boolean}[]) => {
   return ((await createClient()).from("ad_images").insert(images).select())
}

export const updateAd = async(id: string, fields: object) => {
 return (await createClient()).from("ads").update(fields).eq("id", id)
}

export const updateMultipleAds = async(ids: string[], fields: object) => {
   return (await createClient()).from("ads").update(fields).in("id", ids)
}

export const deleteImages = async(paths: string[]) => {
   return (await createClient()).storage.from('ads').remove(paths)
}

export const fetchUnits = async() => {
   const supabase = await createClient()
   return await supabase.from("base_units").select("id, name, abbr, plural, sub_units(id, name, abbr, plural, conversion_factor)")
}

export const fetchSubscriptions = async()=>{
   const supabase = await createClient()
   const {data: {user}} = await supabase.auth.getUser()
   const subs = await supabase.from("subscriptions").select("plan, expires_at").eq("user_id", user?.id)
   const adsCount = await supabase.from("ads").select("count").eq("seller_id", user?.id)
   
   if(subs.error || adsCount.error){
      return {
         subscription: null,
         adsCount: null,
         usage: {
            ads: 0,
            stores: 0, // Assuming you will fetch stores count later
            flashSales: 0, // Assuming you will fetch flash sales count later 
            adImages: 0, // Assuming you will fetch ad images count later
            storage: 0
         },
         error: subs.error || adsCount.error
      }
   }

   const usage = {
      ads: adsCount.data[0].count,
      stores: 1, // Assuming you will fetch stores count later
      flashSales: 0, // Assuming you will fetch flash sales count later
      adImages: 0, // Assuming you will fetch ad images count later
      storage: 2
   }


   return {
      subscription: subs.data[0],
      adsCount: adsCount.data[0].count,
      usage
   }
   
}

export const requestToPay = async(data: object) => {
      return (await createClient()).from("payement_requests").insert(data).select("id, created_at")
}

export const fetchPersonalStores = async()=>{
   const supabase = await createClient()
   const {data: {user}} = await supabase.auth.getUser()

   return await supabase.from("stores").select("*").eq("keeper_id", user?.id)
}

export const fetchStoreData = async(storeID: string) => {
   return (await createClient()).from("store_data").select('*').eq('id', storeID).single()
}

export const createStore = async(data: object) =>{
   return (await createClient()).from("stores").insert(data)
}

export const fetchStoreAds = async() => {
   const cookieStore = await cookies()
   const currency = cookieStore.get('currency')?.value ?? 'UGX'
   return (await createClient()).rpc('fetch_inventory', {desired_currency: currency})
}

export const fetchStores = async() => {
   return (await createClient()).from("store_data").select("*")
}

export const getExcahngeRate = async() => {
   return (await createClient()).from("currency_rates").select("rate, code").in('code', [...env.currencyOptions.map(co => co.value)])
}
 
export const fetchCurrencyRates = async(rates: Currency[]) => {
   return (await createClient()).from("currency_rates").select("code,rate").in('code', rates)
}

export const placeOrder = async(order: Order) => {
   return (await createClient()).rpc('place_order', order)
}

export const fetchOrders = async(storeID?: string)=>{
   let query = (await createClient()).from("orders_view")
      .select("*,date:created_at, items:ads, store:stores(*)")
      .order('created_at', { ascending: false})
   if(storeID){
      return query.eq('store_id', storeID)
   }else{
      const {data: {user}} = await (await createClient()).auth.getUser()
      if(user){
         query = query.eq('buyer_id', user.id)
      }
   }
   return query
}

export const updateOrder = async(order: StoreOrder, action: string) => {
   switch (action) {
      case 'deleted':
         return (await createClient()).rpc("delete_order", {p_order_id: order.id});
      
      default:
         return (await createClient()).rpc("update_order_status", {p_order_id: order.id, p_target_status: action});
   }
}

export const sendInvoice = async(data: {order_id: string}) => {
   return (await createClient()).from("invoices").insert(data).select()
}

export const settlePayement = async(orderID: string, accountProviderName: string) => {
   return (await createClient()).rpc('settle_order_payment', {p_order_id: orderID, p_account_provider_name: accountProviderName})
}

export const deliverOrder = async(order_id: string) => {
   return (await createClient()).rpc('deliver_order', {p_order_id: order_id})
}

export const payForOrder = async(data: {order_id: string, phone: string, method: "airtel"| "mtn"}) => {
   return (await createClient()).rpc('pay', {p_pay_for: 'order', p_details: {order_id: data.order_id, account_number: data.phone, provide_name: data.method}})
}

export const fetchAccount = async() => {
   const supabase = await createClient()
   const {data: {user}} = await supabase.auth.getUser()

   return await supabase.from("remittance_accounts").select("*").eq("user_id", user?.id)
}

export const createRemittanceAccount = async(data: {providers: {account_names: string, account_number: string, provider_name: string, account_currency: string}[]}) => {
   return (await createClient()).from('remittance_accounts').insert(data).select().single()
}

async function getEmbedding(text?: string) {
   if(!text) return;

   const COHERE_URL = process.env.COHERE_API_URL
   const COHERE_API_KEY = process.env.COHERE_API_KEY

   if(!COHERE_API_KEY || !COHERE_URL){
      console.log("Failed to get embedding credentials.")
      return
   }

  const response = await axios.post(
   COHERE_URL,
   {
      model: 'embed-english-v3.0',
      input_type: 'search_query',
      truncate: "END",
      texts: [
         text
      ]
   },
   {
      headers: {
         Authorization: `Bearer ${COHERE_API_KEY}`,
         'Content-Type': 'application/json',
      },
   }
  );

  const {data: {embeddings} } = response
  
  return embeddings; // Returns a vector (e.g., 1536 dimensions)
}

export const setCookie = async(name: string, value: string) => {
   const cookieStore = await cookies()
   cookieStore.set(name, value)
}

export const deleteCookie = async(name: string) => {
   const cookieStore = await cookies()
   cookieStore.delete(name)
}

export const fetchAdImages = async(ad_id: string) => {
   return (await createClient()).from('ad_images').select('*').eq('ad_id', ad_id).is('deleted_at', null)
}

export const deletAdImage = async (id: number) => {
   return (await createClient()).from('ad_images').update({deleted_at: new Date()}).eq('id', id)
}

export const updatePricings = async(pricings: Pricing<any>[]) => {
   return (await createClient()).from('pricings').upsert(pricings, {onConflict: 'id'})
}

export const createFlashPricings = async(fps: FlashPricing[]) => {
   return (await createClient()).from('flash_pricings').insert(fps)
}










