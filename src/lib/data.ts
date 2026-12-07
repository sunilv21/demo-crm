import { Client, Booking, Invoice, User, CustomerLog } from './types';
import { PlaceHolderImages } from './placeholder-images';

export const mockUser: User = {
  id: 'user-1',
  name: 'Alex Doe',
  email: 'alex.doe@unfoldmaps.com',
  avatar: PlaceHolderImages.find(p => p.id === 'user1')?.imageUrl || '',
  role: 'admin',
};

export const mockClients: Client[] = [
  
];

export const mockBookings: Booking[] = [];
export const mockInvoices: Invoice[] = [];

export const mockCustomerLogs: CustomerLog[] = [];

export const mockCustomerLogsWithFollowUp = [];
