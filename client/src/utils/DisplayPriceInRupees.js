export const DisplayPriceInRupees = (price) => {
    const amount = Number(price);
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR'
    }).format(Number.isFinite(amount) ? amount : 0)
}
